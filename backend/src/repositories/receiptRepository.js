import { getDefaultDatabasePool, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  mapCategoryApiId,
  mapDbErrorToHttpError,
  resolveAuditPenggunaId,
  toRupiahInteger,
} from '../utils/financeMapping.js'
import { buildReceiptNumber, getReceiptNumberPrefix, nextReceiptSequence } from '../utils/receiptNumber.js'

export const RECEIPT_NUMBER_LOCK_KEY = 't_kwitansi.no_kwitansi'

// Data access layer kwitansi (t_kwitansi); mendukung kwitansi mandiri & terhubung transaksi.
const RECEIPT_SELECT = `
  SELECT k.id, k.no_kwitansi, k.jenis, k.telah_terima_dari, k.untuk_pembayaran, k.metode_pembayaran,
         k.created_by_nama,
         DATE_FORMAT(CONVERT_TZ(k.created_at, '+00:00', '+07:00'), '%Y-%m-%dT%H:%i:%s') AS created_at,
         DATE_FORMAT(CONVERT_TZ(k.dibatalkan_at, '+00:00', '+07:00'), '%Y-%m-%dT%H:%i:%s') AS dibatalkan_at,
         k.transaksi_id, DATE_FORMAT(k.tanggal, '%Y-%m-%d') AS tanggal,
         k.nominal, t.kategori_dana_id, kd.nama_kategori
  FROM t_kwitansi k
  LEFT JOIN t_transaksi t ON t.id = k.transaksi_id
  LEFT JOIN m_kategori_dana kd ON kd.id = t.kategori_dana_id`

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

async function resolveUserId(db, auditUserId) {
  return auditUserId !== null && auditUserId !== undefined
    ? Number(auditUserId)
    : await resolveAuditPenggunaId(db)
}

// Mengunci baris kwitansi; status dibatalkan hanya ditentukan oleh dibatalkan_at IS NOT NULL.
async function lockActiveReceipt(conn, id) {
  const [rows] = await conn.query(
    `SELECT id, jenis, transaksi_id, dibatalkan_at FROM t_kwitansi WHERE id = ? FOR UPDATE`,
    [id]
  )
  const row = rows[0]
  if (!row) return null
  if (row.dibatalkan_at) {
    throw createHttpError(409, 'CONFLICT', 'Kwitansi sudah dibatalkan sehingga tidak dapat diubah.')
  }
  return row
}

// Menyisipkan kwitansi bernomor urut berikutnya dalam transaksi DB aktif (dipakai kwitansi mandiri, transaksi, & verifikasi infaq).
// Pemanggil wajib membungkus transaksi dengan withDatabaseTransaction(..., { advisoryLockKey: RECEIPT_NUMBER_LOCK_KEY })
// agar GET_LOCK diambil sebelum BEGIN dan RELEASE_LOCK dijalankan di finally setelah COMMIT/ROLLBACK.
export async function insertReceiptInTransaction(conn, { transactionId = null, type = 'pemasukan', payer, purpose, method, amount, date, userId }) {
  const prefix = getReceiptNumberPrefix(date)
  const [existingRows] = prefix
    ? await conn.query(
        `SELECT no_kwitansi FROM t_kwitansi WHERE no_kwitansi LIKE ?`,
        [`${prefix}%`]
      )
    : await conn.query(
        `SELECT no_kwitansi FROM t_kwitansi WHERE no_kwitansi REGEXP '^[0-9]+$'`
      )
  const number = buildReceiptNumber(date, nextReceiptSequence(existingRows.map((row) => row.no_kwitansi), prefix))

  const [insertResult] = await conn.query(
    `INSERT INTO t_kwitansi (
       transaksi_id, jenis, no_kwitansi, telah_terima_dari, untuk_pembayaran, metode_pembayaran, nominal, tanggal, created_by
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [transactionId, type, number, payer, purpose, method, amount, date, userId]
  )
  const [rows] = await conn.query(`${RECEIPT_SELECT} WHERE k.id = ?`, [insertResult.insertId])
  return mapReceiptRow(rows[0])
}

// Data access layer kwitansi (t_kwitansi).
export function createReceiptRepository(db = getDefaultDatabasePool()) {
  return {
    async findAll() {
      const [rows] = await db.query(`${RECEIPT_SELECT} ORDER BY k.id DESC`)
      return rows.map(mapReceiptRow)
    },

    // Menerbitkan kwitansi mandiri (transaksi_id NULL) tanpa menyisipkan baris ke t_transaksi.
    async create({ type = 'pemasukan', payer, purpose, method, amount, date }, auditUserId = null) {
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) =>
            insertReceiptInTransaction(conn, {
              transactionId: null,
              type,
              payer,
              purpose,
              method,
              amount,
              date,
              userId,
            }),
          userId,
          { advisoryLockKey: RECEIPT_NUMBER_LOCK_KEY }
        )
      } catch (error) {
        if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
          throw createHttpError(409, 'CONFLICT', 'Nomor kwitansi bentrok dengan kwitansi lain. Silakan simpan ulang.')
        }
        throw mapDbErrorToHttpError(error)
      }
    },

    // Mengubah isi dokumen kwitansi tanpa mengubah nomor maupun transaksi terkait; saldo kas tidak berubah.
    async update(rawId, { type = 'pemasukan', payer, purpose, method, amount, date }, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const found = await lockActiveReceipt(conn, Number(rawId))
            if (!found) return null

            await conn.query(
              `UPDATE t_kwitansi
               SET jenis = ?, telah_terima_dari = ?, untuk_pembayaran = ?, metode_pembayaran = ?,
                   nominal = ?, tanggal = ?, updated_at = CURRENT_TIMESTAMP, updated_by = ?
               WHERE id = ?`,
              [type, payer, purpose, method, amount, date, userId, Number(rawId)]
            )
            const [rows] = await conn.query(`${RECEIPT_SELECT} WHERE k.id = ?`, [Number(rawId)])
            return mapReceiptRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    // Membatalkan kwitansi (baris tetap tersimpan); transaksi keuangan terkait tidak pernah dihapus dari endpoint ini.
    async cancelById(rawId, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      const resolvedAuditUserId = typeof auditUserId === 'object' && auditUserId !== null ? null : auditUserId
      try {
        const userId = await resolveUserId(db, resolvedAuditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const found = await lockActiveReceipt(conn, Number(rawId))
            if (!found) return null

            await conn.query(
              `UPDATE t_kwitansi
               SET dibatalkan_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, updated_by = ?
               WHERE id = ?`,
              [userId, Number(rawId)]
            )

            const [rows] = await conn.query(`${RECEIPT_SELECT} WHERE k.id = ?`, [Number(rawId)])
            return { receipt: mapReceiptRow(rows[0]), deletedTransactionId: null }
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultReceiptRepository = createReceiptRepository()
