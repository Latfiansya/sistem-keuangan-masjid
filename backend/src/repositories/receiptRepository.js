import { getDefaultDatabasePool, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  mapCategoryApiId,
  mapPgErrorToHttpError,
  resolveAuditPenggunaId,
  toRupiahInteger,
} from '../utils/financeMapping.js'
import { buildReceiptNumber, getReceiptNumberPrefix, nextReceiptSequence } from '../utils/receiptNumber.js'

// Data access layer kwitansi (keu_masjid.t_kwitansi); mendukung kwitansi mandiri & terhubung transaksi.
const RECEIPT_SELECT = `
  SELECT k.id, k.no_kwitansi, k.jenis, k.telah_terima_dari, k.untuk_pembayaran, k.metode_pembayaran,
         k.created_by_nama, to_char(k.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at,
         to_char(k.dibatalkan_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS') AS dibatalkan_at,
         k.transaksi_id, to_char(k.tanggal, 'YYYY-MM-DD') AS tanggal,
         k.nominal, t.kategori_dana_id, kd.nama_kategori
  FROM keu_masjid.t_kwitansi k
  LEFT JOIN keu_masjid.t_transaksi t ON t.id = k.transaksi_id
  LEFT JOIN keu_masjid.m_kategori_dana kd ON kd.id = t.kategori_dana_id`

function mapReceiptRow(row) {
  const cancelled = Boolean(row.dibatalkan_at)
  return {
    id: String(row.id),
    number: row.no_kwitansi,
    type: row.jenis === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
    payer: row.telah_terima_dari,
    purpose: row.untuk_pembayaran,
    method: row.metode_pembayaran,
    amount: toRupiahInteger(row.nominal, 'Nominal kwitansi'),
    date: row.tanggal,
    status: cancelled ? 'Dibatalkan' : 'Aktif',
    cancelledAt: row.dibatalkan_at || null,
    transactionId: row.transaksi_id === null ? null : String(row.transaksi_id),
    categoryId: row.kategori_dana_id === null ? null : mapCategoryApiId(row.kategori_dana_id),
    categoryLabel: row.nama_kategori || '',
    createdBy: row.created_by_nama || '',
    createdAt: row.created_at,
  }
}

async function setAuditUser(client, auditUserId) {
  const userId = auditUserId ? Number(auditUserId) : await resolveAuditPenggunaId(client)
  await client.query("SELECT set_config('app.user_id', $1, true)", [String(userId)])
  return userId
}

// Mengunci baris kwitansi; status dibatalkan hanya ditentukan oleh dibatalkan_at IS NOT NULL.
async function lockActiveReceipt(client, id) {
  const found = await client.query(
    `SELECT id, jenis, transaksi_id, dibatalkan_at FROM keu_masjid.t_kwitansi WHERE id = $1 FOR UPDATE`,
    [id]
  )
  const row = found.rows[0]
  if (!row) return null
  if (row.dibatalkan_at) {
    throw createHttpError(409, 'CONFLICT', 'Kwitansi sudah dibatalkan sehingga tidak dapat diubah.')
  }
  return row
}

// Menyisipkan kwitansi bernomor urut berikutnya dalam transaksi DB aktif (dipakai kwitansi mandiri & transaksi pemasukan).
export async function insertReceiptInTransaction(client, { transactionId = null, type = 'pemasukan', payer, purpose, method, amount, date, userId }) {
  // Kunci antrean penomoran agar dua kwitansi yang dibuat bersamaan tidak mendapat nomor sama.
  // Kwitansi dibatalkan tetap ikut dihitung sehingga nomornya tidak pernah dipakai ulang.
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('keu_masjid.t_kwitansi.no_kwitansi'))`)
  const prefix = getReceiptNumberPrefix(date)
  const existing = prefix
    ? await client.query(
        `SELECT no_kwitansi FROM keu_masjid.t_kwitansi WHERE no_kwitansi LIKE $1`,
        [`${prefix}%`]
      )
    : await client.query(
        `SELECT no_kwitansi FROM keu_masjid.t_kwitansi WHERE no_kwitansi ~ '^[0-9]+$'`
      )
  const number = buildReceiptNumber(date, nextReceiptSequence(existing.rows.map((row) => row.no_kwitansi), prefix))

  const receipt = await client.query(
    `INSERT INTO keu_masjid.t_kwitansi (
       transaksi_id, jenis, no_kwitansi, telah_terima_dari, untuk_pembayaran, metode_pembayaran, nominal, tanggal, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9)
     RETURNING id`,
    [transactionId, type, number, payer, purpose, method, amount, date, userId]
  )
  const { rows } = await client.query(`${RECEIPT_SELECT} WHERE k.id = $1`, [receipt.rows[0].id])
  return mapReceiptRow(rows[0])
}

// Data access layer kwitansi (keu_masjid.t_kwitansi).
export function createReceiptRepository(db = getDefaultDatabasePool()) {
  return {
    async findAll() {
      const { rows } = await db.query(`${RECEIPT_SELECT} ORDER BY k.id DESC`)
      return rows.map(mapReceiptRow)
    },

    // Menerbitkan kwitansi mandiri (transaksi_id NULL) tanpa menyisipkan baris ke t_transaksi.
    async create({ type = 'pemasukan', payer, purpose, method, amount, date }, auditUserId = null) {
      try {
        return await withDatabaseTransaction(db, async (client) => {
          const userId = await setAuditUser(client, auditUserId)
          return insertReceiptInTransaction(client, {
            transactionId: null,
            type,
            payer,
            purpose,
            method,
            amount,
            date,
            userId,
          })
        })
      } catch (error) {
        if (error?.code === '23505') {
          throw createHttpError(409, 'CONFLICT', 'Nomor kwitansi bentrok dengan kwitansi lain. Silakan simpan ulang.')
        }
        throw mapPgErrorToHttpError(error)
      }
    },

    // Mengubah isi dokumen kwitansi tanpa mengubah nomor maupun transaksi terkait; saldo kas tidak berubah.
    async update(rawId, { type = 'pemasukan', payer, purpose, method, amount, date }, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      try {
        return await withDatabaseTransaction(db, async (client) => {
          const userId = await setAuditUser(client, auditUserId)
          const found = await lockActiveReceipt(client, Number(rawId))
          if (!found) return null

          await client.query(
            `UPDATE keu_masjid.t_kwitansi
             SET jenis = $2, telah_terima_dari = $3, untuk_pembayaran = $4, metode_pembayaran = $5,
                 nominal = $6, tanggal = $7::date, updated_at = CURRENT_TIMESTAMP, updated_by = $8
             WHERE id = $1`,
            [Number(rawId), type, payer, purpose, method, amount, date, userId]
          )
          const { rows } = await client.query(`${RECEIPT_SELECT} WHERE k.id = $1`, [Number(rawId)])
          return mapReceiptRow(rows[0])
        })
      } catch (error) {
        throw mapPgErrorToHttpError(error)
      }
    },

    // Membatalkan kwitansi (baris tetap tersimpan); untuk kwitansi terhubung, opsional ikut menghapus transaksinya.
    async cancelById(rawId, { withTransaction = false } = {}, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      try {
        return await withDatabaseTransaction(db, async (client) => {
          const userId = await setAuditUser(client, auditUserId)
          const found = await lockActiveReceipt(client, Number(rawId))
          if (!found) return null

          await client.query(
            `UPDATE keu_masjid.t_kwitansi
             SET dibatalkan_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, updated_by = $2
             WHERE id = $1`,
            [Number(rawId), userId]
          )

          let deletedTransactionId = null
          if (withTransaction && found.transaksi_id !== null) {
            // FK ON DELETE SET NULL: kwitansi tetap tersimpan dengan transaksi_id NULL.
            const delRes = await client.query(
              `DELETE FROM keu_masjid.t_transaksi WHERE id = $1 RETURNING id`,
              [found.transaksi_id]
            )
            deletedTransactionId = delRes.rows[0] ? String(delRes.rows[0].id) : null
          }
          const { rows } = await client.query(`${RECEIPT_SELECT} WHERE k.id = $1`, [Number(rawId)])
          return { receipt: mapReceiptRow(rows[0]), deletedTransactionId }
        })
      } catch (error) {
        throw mapPgErrorToHttpError(error)
      }
    },
  }
}

export const defaultReceiptRepository = createReceiptRepository()
