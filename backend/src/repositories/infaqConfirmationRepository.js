import { getDefaultDatabasePool, toBool, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  mapCategoryApiId,
  mapDbErrorToHttpError,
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
import { RECEIPT_NUMBER_LOCK_KEY, insertReceiptInTransaction } from './receiptRepository.js'

export const INFAQ_REFERENCE_LOCK_KEY = 't_konfirmasi_infaq.kode_referensi'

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
         DATE_FORMAT(CONVERT_TZ(ki.verified_at, '+00:00', '+07:00'), '%Y-%m-%dT%H:%i:%s') AS verified_at,
         DATE_FORMAT(CONVERT_TZ(ki.created_at, '+00:00', '+07:00'), '%Y-%m-%dT%H:%i:%s') AS created_at,
         DATE_FORMAT(CONVERT_TZ(ki.created_at, '+00:00', '+07:00'), '%Y-%m-%d') AS created_date_wib
  FROM t_konfirmasi_infaq ki
  LEFT JOIN m_kategori_dana kd ON kd.id = ki.kategori_dana_id
  LEFT JOIN t_kwitansi kw ON kw.id = ki.kwitansi_id
  LEFT JOIN m_pengguna pv ON pv.id = ki.verified_by`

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

async function resolveUserId(db, auditUserId) {
  return auditUserId !== null && auditUserId !== undefined
    ? Number(auditUserId)
    : await resolveAuditPenggunaId(db)
}

// Data access layer Konfirmasi Infaq (t_konfirmasi_infaq).
export function createInfaqConfirmationRepository(db = getDefaultDatabasePool()) {
  return {
    async getWhatsappConfig() {
      const [rows] = await db.query(
        `SELECT telepon,
                konfirmasi_wa_aktif,
                template_wa_konfirmasi,
                template_wa_terverifikasi,
                template_wa_belum_terverifikasi
         FROM m_pengaturan_website
         WHERE id = 1
         LIMIT 1`
      )
      const row = rows[0]
      return {
        contactPhone: row?.telepon?.trim() || '',
        whatsappEnabled:
          row && row.konfirmasi_wa_aktif !== null && row.konfirmasi_wa_aktif !== undefined
            ? toBool(row.konfirmasi_wa_aktif)
            : true,
        confirmationTemplate: row?.template_wa_konfirmasi?.trim() || DEFAULT_WA_CONFIRMATION_TEMPLATE,
        verifiedTemplate: row?.template_wa_terverifikasi?.trim() || DEFAULT_WA_VERIFIED_TEMPLATE,
        unverifiedTemplate: row?.template_wa_belum_terverifikasi?.trim() || DEFAULT_WA_UNVERIFIED_TEMPLATE,
      }
    },

    async createConfirmation({ donorName, isAnonymous, whatsappNumber, claimedAmount, paymentMethod, note }) {
      const storedName = isAnonymous ? 'Hamba Allah' : String(donorName || '').trim() || 'Hamba Allah'
      const encodedNote = encodeConfirmationNote(paymentMethod, note)

      try {
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const now = new Date()
            const prefix = getInfaqReferencePrefix(now)
            const [existingRows] = await conn.query(
              `SELECT kode_referensi
               FROM t_konfirmasi_infaq
               WHERE kode_referensi LIKE ?`,
              [`${prefix}%`]
            )
            const nextSeq = nextInfaqSequence(
              existingRows.map((row) => row.kode_referensi),
              prefix
            )
            const kodeReferensi = buildInfaqReferenceCode(now, nextSeq)

            const [insertResult] = await conn.query(
              `INSERT INTO t_konfirmasi_infaq (
                 kode_referensi, nama_pemberi, nomor_whatsapp, nominal_dilaporkan, catatan, status
               )
               VALUES (?, ?, ?, ?, ?, 'menunggu')`,
              [kodeReferensi, storedName, whatsappNumber, claimedAmount, encodedNote]
            )
            const [rows] = await conn.query(`${CONFIRMATION_SELECT} WHERE ki.id = ?`, [insertResult.insertId])
            return mapConfirmationRow(rows[0])
          },
          null,
          { advisoryLockKey: INFAQ_REFERENCE_LOCK_KEY }
        )
      } catch (error) {
        if (error?.isAppError) throw error
        if (
          (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') &&
          String(error?.sqlMessage ?? '').includes('uq_t_konfirmasi_infaq_kode')
        ) {
          throw createHttpError(409, 'CONFLICT', 'Kode referensi konfirmasi bentrok. Silakan kirim ulang.')
        }
        throw mapDbErrorToHttpError(error)
      }
    },

    async listConfirmations({ status = '', search = '' } = {}) {
      const whereParts = []
      const params = []

      if (status) {
        params.push(status)
        whereParts.push('ki.status = ?')
      }
      if (search) {
        const likeTerm = `%${search}%`
        params.push(likeTerm, likeTerm, likeTerm, likeTerm, likeTerm)
        whereParts.push(
          "(ki.kode_referensi LIKE ? OR ki.nama_pemberi LIKE ? OR ki.nomor_whatsapp LIKE ? OR COALESCE(ki.catatan, '') LIKE ? OR COALESCE(ki.catatan_admin, '') LIKE ?)"
        )
      }

      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : ''
      const [listRows] = await db.query(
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

      const [countRows] = await db.query(
        `SELECT status, COUNT(*) AS total
         FROM t_konfirmasi_infaq
         GROUP BY status`
      )

      const counts = {
        all: 0,
        menunggu: 0,
        terverifikasi: 0,
        belum_terverifikasi: 0,
      }
      for (const row of countRows) {
        const total = Number(row.total ?? 0)
        counts.all += total
        if (Object.hasOwn(counts, row.status)) {
          counts[row.status] = total
        }
      }

      return {
        items: listRows.map(mapConfirmationRow),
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
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [lockRows] = await conn.query(
              `SELECT id, kode_referensi, nama_pemberi, nomor_whatsapp, nominal_dilaporkan, catatan, status,
                      DATE_FORMAT(CONVERT_TZ(created_at, '+00:00', '+07:00'), '%Y-%m-%d') AS created_date_wib
               FROM t_konfirmasi_infaq
               WHERE id = ?
               FOR UPDATE`,
              [confirmationId]
            )
            const lockedRow = lockRows[0]
            if (!lockedRow) return null
            if (lockedRow.status === 'terverifikasi') {
              throw createHttpError(409, 'CONFLICT', 'Konfirmasi infaq ini sudah diverifikasi sebelumnya.')
            }

            // Baca m_kategori_dana di statement terpisah sebelum INSERT t_transaksi agar bebas error 1442 MariaDB.
            const [catRows] = await conn.query(
              `SELECT id, nama_kategori
               FROM m_kategori_dana
               WHERE id = ? AND aktif = 1
               LIMIT 1`,
              [dbCategoryId]
            )
            if (!catRows[0]) {
              throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana tidak ditemukan atau tidak aktif.')
            }

            const txDate = getWibDateParts().isoDate
            const entries = buildVerifiedEntries(lockedRow)
            const normalizedNotes = String(entries.transactionNotes ?? '').trim().slice(0, 1000) || null
            const normalizedAdminNote = String(adminNote ?? '').trim().slice(0, 500) || null

            const [txInsertResult] = await conn.query(
              `INSERT INTO t_transaksi (
                 kategori_dana_id, pengguna_id, jenis, nama_kategori, uraian, nominal, keterangan, tanggal, created_by
               )
               VALUES (?, ?, 'MASUK', ?, ?, ?, ?, ?, ?)`,
              [
                dbCategoryId,
                userId,
                catRows[0].nama_kategori,
                entries.transactionDescription,
                verifiedAmount,
                normalizedNotes,
                txDate,
                userId,
              ]
            )

            const [txRows] = await conn.query(
              `SELECT id, kategori_dana_id, jenis, uraian, nominal, keterangan,
                      DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal
               FROM t_transaksi
               WHERE id = ?
               LIMIT 1`,
              [txInsertResult.insertId]
            )
            const txRow = txRows[0]

            const receipt = await insertReceiptInTransaction(conn, {
              transactionId: txRow.id,
              type: 'pemasukan',
              payer: entries.receiptPayer,
              purpose: entries.transactionDescription,
              method: entries.receiptMethod,
              amount: verifiedAmount,
              date: txDate,
              userId,
            })

            await conn.query(
              `UPDATE t_konfirmasi_infaq
               SET status = 'terverifikasi',
                   nominal_terverifikasi = ?,
                   kategori_dana_id = ?,
                   transaksi_id = ?,
                   kwitansi_id = ?,
                   catatan_admin = ?,
                   verified_by = ?,
                   verified_at = CURRENT_TIMESTAMP,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [
                verifiedAmount,
                dbCategoryId,
                txRow.id,
                Number(receipt.id),
                normalizedAdminNote,
                userId,
                userId,
                confirmationId,
              ]
            )

            const [rows] = await conn.query(`${CONFIRMATION_SELECT} WHERE ki.id = ?`, [confirmationId])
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
          },
          userId,
          { advisoryLockKey: RECEIPT_NUMBER_LOCK_KEY }
        )
      } catch (error) {
        if (error?.isAppError) throw error
        if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
          throw createHttpError(409, 'CONFLICT', 'Konflik pencatatan verifikasi atau nomor kwitansi. Silakan coba ulang.')
        }
        throw mapDbErrorToHttpError(error)
      }
    },

    // Menandai belum terverifikasi (tanpa menyentuh t_transaksi atau t_kwitansi); blokir 409 jika sudah terverifikasi.
    async markUnverifiedById(rawId, { adminNote }, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      const confirmationId = Number(rawId)
      const normalizedAdminNote = String(adminNote ?? '').trim().slice(0, 500) || null

      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [lockRows] = await conn.query(
              `SELECT id, status FROM t_konfirmasi_infaq WHERE id = ? FOR UPDATE`,
              [confirmationId]
            )
            const lockedRow = lockRows[0]
            if (!lockedRow) return null
            if (lockedRow.status === 'terverifikasi') {
              throw createHttpError(
                409,
                'CONFLICT',
                'Konfirmasi infaq yang sudah terverifikasi tidak dapat diubah menjadi belum terverifikasi.'
              )
            }

            await conn.query(
              `UPDATE t_konfirmasi_infaq
               SET status = 'belum_terverifikasi',
                   catatan_admin = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [normalizedAdminNote, userId, confirmationId]
            )

            const [rows] = await conn.query(`${CONFIRMATION_SELECT} WHERE ki.id = ?`, [confirmationId])
            return mapConfirmationRow(rows[0])
          },
          userId
        )
      } catch (error) {
        if (error?.isAppError) throw error
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultInfaqConfirmationRepository = createInfaqConfirmationRepository()
