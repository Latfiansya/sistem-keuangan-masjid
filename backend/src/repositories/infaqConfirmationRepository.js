import { getDefaultDatabasePool, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  mapCategoryApiId,
  mapPgErrorToHttpError,
  resolveAuditPenggunaId,
  resolveCategoryDbId,
  toRupiahInteger,
} from '../utils/financeMapping.js'
import {
  DEFAULT_WA_CONFIRMATION_TEMPLATE,
  DEFAULT_WA_UNVERIFIED_TEMPLATE,
  DEFAULT_WA_VERIFIED_TEMPLATE,
  buildInfaqReferenceCode,
  decodeConfirmationNote,
  encodeConfirmationNote,
  getInfaqReferencePrefix,
  getWibDateParts,
  nextInfaqSequence,
} from '../utils/infaqWhatsapp.js'
import { insertReceiptInTransaction } from './receiptRepository.js'

const CONFIRMATION_SELECT = `
  SELECT ki.id,
         ki.kode_referensi,
         ki.nama_pemberi,
         ki.nomor_whatsapp,
         ki.nominal_dilaporkan,
         ki.catatan,
         ki.status,
         ki.nominal_terverifikasi,
         ki.kategori_dana_id,
         kd.nama_kategori,
         ki.transaksi_id,
         ki.kwitansi_id,
         kw.no_kwitansi,
         ki.catatan_admin,
         ki.verified_by,
         pv.nama AS verified_by_nama,
         to_char(ki.verified_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS') AS verified_at,
         to_char(ki.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at,
         to_char(ki.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS created_date_wib
  FROM keu_masjid.t_konfirmasi_infaq ki
  LEFT JOIN keu_masjid.m_kategori_dana kd ON kd.id = ki.kategori_dana_id
  LEFT JOIN keu_masjid.t_kwitansi kw ON kw.id = ki.kwitansi_id
  LEFT JOIN keu_masjid.m_pengguna pv ON pv.id = ki.verified_by`

function mapConfirmationRow(row) {
  const decoded = decodeConfirmationNote(row.catatan)
  const donorName = String(row.nama_pemberi || '').trim() || 'Hamba Allah'
  return {
    id: String(row.id),
    kodeReferensi: row.kode_referensi,
    donorName,
    isAnonymous: donorName.toLowerCase() === 'hamba allah',
    whatsappNumber: row.nomor_whatsapp,
    claimedAmount: toRupiahInteger(row.nominal_dilaporkan, 'Nominal dilaporkan'),
    paymentMethod: decoded.paymentMethod,
    note: decoded.note,
    rawNote: row.catatan || '',
    status: row.status,
    verifiedAmount:
      row.nominal_terverifikasi === null || row.nominal_terverifikasi === undefined
        ? null
        : toRupiahInteger(row.nominal_terverifikasi, 'Nominal terverifikasi'),
    categoryId:
      row.kategori_dana_id === null || row.kategori_dana_id === undefined
        ? null
        : mapCategoryApiId(row.kategori_dana_id),
    categoryLabel: row.nama_kategori || '',
    transactionId:
      row.transaksi_id === null || row.transaksi_id === undefined ? null : String(row.transaksi_id),
    receiptId:
      row.kwitansi_id === null || row.kwitansi_id === undefined ? null : String(row.kwitansi_id),
    receiptNumber: row.no_kwitansi || '',
    adminNote: row.catatan_admin || '',
    verifiedBy: row.verified_by === null || row.verified_by === undefined ? null : String(row.verified_by),
    verifiedByName: row.verified_by_nama || '',
    verifiedAt: row.verified_at || null,
    createdAt: row.created_at,
    createdDateWib: row.created_date_wib,
  }
}

async function setAuditUser(client, auditUserId) {
  const userId = auditUserId ? Number(auditUserId) : await resolveAuditPenggunaId(client)
  await client.query("SELECT set_config('app.user_id', $1, true)", [String(userId)])
  return userId
}

// Data access layer Konfirmasi Infaq (keu_masjid.t_konfirmasi_infaq).
export function createInfaqConfirmationRepository(db = getDefaultDatabasePool()) {
  return {
    async getWhatsappConfig() {
      const { rows } = await db.query(
        `SELECT telepon,
                konfirmasi_wa_aktif,
                template_wa_konfirmasi,
                template_wa_terverifikasi,
                template_wa_belum_terverifikasi
         FROM keu_masjid.m_pengaturan_website
         WHERE id = 1
         LIMIT 1`
      )
      const row = rows[0]
      return {
        contactPhone: row?.telepon?.trim() || '',
        whatsappEnabled: row ? row.konfirmasi_wa_aktif !== false : true,
        confirmationTemplate: row?.template_wa_konfirmasi?.trim() || DEFAULT_WA_CONFIRMATION_TEMPLATE,
        verifiedTemplate: row?.template_wa_terverifikasi?.trim() || DEFAULT_WA_VERIFIED_TEMPLATE,
        unverifiedTemplate: row?.template_wa_belum_terverifikasi?.trim() || DEFAULT_WA_UNVERIFIED_TEMPLATE,
      }
    },

    async createConfirmation({ donorName, isAnonymous, whatsappNumber, claimedAmount, paymentMethod, note }) {
      const storedName = isAnonymous ? 'Hamba Allah' : String(donorName || '').trim() || 'Hamba Allah'
      const encodedNote = encodeConfirmationNote(paymentMethod, note)

      try {
        return await withDatabaseTransaction(db, async (client) => {
          // Kunci antrean penomoran harian agar submit bersamaan tidak pernah menghasilkan kode referensi sama.
          await client.query(`SELECT pg_advisory_xact_lock(hashtext('keu_masjid.t_konfirmasi_infaq.kode_referensi'))`)
          const now = new Date()
          const prefix = getInfaqReferencePrefix(now)
          const existing = await client.query(
            `SELECT kode_referensi
             FROM keu_masjid.t_konfirmasi_infaq
             WHERE kode_referensi LIKE $1`,
            [`${prefix}%`]
          )
          const nextSeq = nextInfaqSequence(
            existing.rows.map((row) => row.kode_referensi),
            prefix
          )
          const kodeReferensi = buildInfaqReferenceCode(now, nextSeq)

          const insertRes = await client.query(
            `INSERT INTO keu_masjid.t_konfirmasi_infaq (
               kode_referensi, nama_pemberi, nomor_whatsapp, nominal_dilaporkan, catatan, status
             )
             VALUES ($1, $2, $3, $4, $5, 'menunggu')
             RETURNING id`,
            [kodeReferensi, storedName, whatsappNumber, claimedAmount, encodedNote]
          )
          const { rows } = await client.query(`${CONFIRMATION_SELECT} WHERE ki.id = $1`, [insertRes.rows[0].id])
          return mapConfirmationRow(rows[0])
        })
      } catch (error) {
        if (error?.isAppError) throw error
        if (error?.code === '23505' && error.constraint === 'uq_t_konfirmasi_infaq_kode') {
          throw createHttpError(409, 'CONFLICT', 'Kode referensi konfirmasi bentrok. Silakan kirim ulang.')
        }
        throw mapPgErrorToHttpError(error)
      }
    },

    async listConfirmations({ status = '', search = '' } = {}) {
      const whereParts = []
      const params = []

      if (status) {
        params.push(status)
        whereParts.push(`ki.status = $${params.length}`)
      }
      if (search) {
        params.push(`%${search}%`)
        const idx = params.length
        whereParts.push(
          `(ki.kode_referensi ILIKE $${idx} OR ki.nama_pemberi ILIKE $${idx} OR ki.nomor_whatsapp ILIKE $${idx} OR COALESCE(ki.catatan, '') ILIKE $${idx} OR COALESCE(ki.catatan_admin, '') ILIKE $${idx})`
        )
      }

      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : ''
      const listRes = await db.query(
        `${CONFIRMATION_SELECT}
         ${whereSql}
         ORDER BY
           CASE ki.status
             WHEN 'menunggu' THEN 0
             WHEN 'belum_terverifikasi' THEN 1
             ELSE 2
           END ASC,
           ki.created_at DESC,
           ki.id DESC`,
        params
      )

      const countRes = await db.query(
        `SELECT status, COUNT(*)::int AS total
         FROM keu_masjid.t_konfirmasi_infaq
         GROUP BY status`
      )

      const counts = {
        all: 0,
        menunggu: 0,
        terverifikasi: 0,
        belum_terverifikasi: 0,
      }
      for (const row of countRes.rows) {
        const total = Number(row.total ?? 0)
        counts.all += total
        if (Object.hasOwn(counts, row.status)) {
          counts[row.status] = total
        }
      }

      return {
        items: listRes.rows.map(mapConfirmationRow),
        counts,
      }
    },

    // Verifikasi atomik: kunci baris -> catat t_transaksi -> terbitkan t_kwitansi -> perbarui t_konfirmasi_infaq.
    async verifyConfirmationById(rawId, { verifiedAmount, categoryId, adminNote, buildVerifiedEntries }, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      const confirmationId = Number(rawId)
      const dbCategoryId = resolveCategoryDbId(categoryId)
      if (!dbCategoryId) {
        throw createHttpError(400, 'BAD_REQUEST', 'Pilih kategori dana yang tersedia.')
      }

      try {
        return await withDatabaseTransaction(db, async (client) => {
          const userId = await setAuditUser(client, auditUserId)

          const lockRes = await client.query(
            `SELECT id, kode_referensi, nama_pemberi, nomor_whatsapp, nominal_dilaporkan, catatan, status,
                    to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS created_date_wib
             FROM keu_masjid.t_konfirmasi_infaq
             WHERE id = $1
             FOR UPDATE`,
            [confirmationId]
          )
          const lockedRow = lockRes.rows[0]
          if (!lockedRow) return null
          if (lockedRow.status === 'terverifikasi') {
            throw createHttpError(409, 'CONFLICT', 'Konfirmasi infaq ini sudah diverifikasi sebelumnya.')
          }

          const catRes = await client.query(
            `SELECT id, nama_kategori
             FROM keu_masjid.m_kategori_dana
             WHERE id = $1 AND aktif = true
             LIMIT 1`,
            [dbCategoryId]
          )
          if (!catRes.rows[0]) {
            throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana tidak ditemukan atau tidak aktif.')
          }

          const txDate = getWibDateParts().isoDate
          const entries = buildVerifiedEntries(lockedRow)
          const normalizedNotes = String(entries.transactionNotes ?? '').trim().slice(0, 1000) || null
          const normalizedAdminNote = String(adminNote ?? '').trim().slice(0, 500) || null

          const txRes = await client.query(
            `INSERT INTO keu_masjid.t_transaksi (
               kategori_dana_id, pengguna_id, jenis, nama_kategori, uraian, nominal, keterangan, tanggal, created_by
             )
             VALUES ($1, $2, 'MASUK', $3, $4, $5, $6, $7::date, $8)
             RETURNING id, kategori_dana_id, jenis, uraian, nominal, keterangan, to_char(tanggal, 'YYYY-MM-DD') AS tanggal`,
            [
              dbCategoryId,
              userId,
              catRes.rows[0].nama_kategori,
              entries.transactionDescription,
              verifiedAmount,
              normalizedNotes,
              txDate,
              userId,
            ]
          )
          const txRow = txRes.rows[0]

          const receipt = await insertReceiptInTransaction(client, {
            transactionId: txRow.id,
            type: 'pemasukan',
            payer: entries.receiptPayer,
            purpose: entries.transactionDescription,
            method: entries.receiptMethod,
            amount: verifiedAmount,
            date: txDate,
            userId,
          })

          await client.query(
            `UPDATE keu_masjid.t_konfirmasi_infaq
             SET status = 'terverifikasi',
                 nominal_terverifikasi = $2,
                 kategori_dana_id = $3,
                 transaksi_id = $4,
                 kwitansi_id = $5,
                 catatan_admin = $6,
                 verified_by = $7,
                 verified_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = $7
             WHERE id = $1`,
            [
              confirmationId,
              verifiedAmount,
              dbCategoryId,
              txRow.id,
              Number(receipt.id),
              normalizedAdminNote,
              userId,
            ]
          )

          const { rows } = await client.query(`${CONFIRMATION_SELECT} WHERE ki.id = $1`, [confirmationId])
          return {
            confirmation: mapConfirmationRow(rows[0]),
            transaction: {
              id: String(txRow.id),
              date: txRow.tanggal,
              categoryId: mapCategoryApiId(txRow.kategori_dana_id),
              type: 'income',
              description: txRow.uraian,
              amount: toRupiahInteger(txRow.nominal, 'Nominal transaksi'),
              notes: txRow.keterangan || '',
            },
            receipt,
          }
        })
      } catch (error) {
        if (error?.isAppError) throw error
        if (error?.code === '23505') {
          throw createHttpError(409, 'CONFLICT', 'Konflik pencatatan verifikasi atau nomor kwitansi. Silakan coba ulang.')
        }
        throw mapPgErrorToHttpError(error)
      }
    },

    // Menandai belum terverifikasi (tanpa menyentuh t_transaksi atau t_kwitansi); blokir 409 jika sudah terverifikasi.
    async markUnverifiedById(rawId, { adminNote }, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      const confirmationId = Number(rawId)
      const normalizedAdminNote = String(adminNote ?? '').trim().slice(0, 500) || null

      try {
        return await withDatabaseTransaction(db, async (client) => {
          const userId = await setAuditUser(client, auditUserId)
          const lockRes = await client.query(
            `SELECT id, status FROM keu_masjid.t_konfirmasi_infaq WHERE id = $1 FOR UPDATE`,
            [confirmationId]
          )
          const lockedRow = lockRes.rows[0]
          if (!lockedRow) return null
          if (lockedRow.status === 'terverifikasi') {
            throw createHttpError(
              409,
              'CONFLICT',
              'Konfirmasi infaq yang sudah terverifikasi tidak dapat diubah menjadi belum terverifikasi.'
            )
          }

          await client.query(
            `UPDATE keu_masjid.t_konfirmasi_infaq
             SET status = 'belum_terverifikasi',
                 catatan_admin = $2,
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = $3
             WHERE id = $1`,
            [confirmationId, normalizedAdminNote, userId]
          )

          const { rows } = await client.query(`${CONFIRMATION_SELECT} WHERE ki.id = $1`, [confirmationId])
          return mapConfirmationRow(rows[0])
        })
      } catch (error) {
        if (error?.isAppError) throw error
        throw mapPgErrorToHttpError(error)
      }
    },
  }
}

export const defaultInfaqConfirmationRepository = createInfaqConfirmationRepository()
