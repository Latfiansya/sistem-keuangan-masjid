import { getDefaultDatabasePool, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  mapCategoryApiId,
  mapDbErrorToHttpError,
  resolveAuditPenggunaId,
  resolveCategoryDbId,
  toRupiahInteger,
} from '../utils/financeMapping.js'

const TRANSFER_SELECT = `
  SELECT t.id, DATE_FORMAT(t.tanggal, '%Y-%m-%d') AS tanggal,
         t.kategori_dana_asal_id, ka.nama_kategori AS asal_nama,
         t.kategori_dana_tujuan_id, kt.nama_kategori AS tujuan_nama,
         t.nominal, t.keterangan, t.created_by_nama
  FROM t_transfer_dana t
  JOIN m_kategori_dana ka ON ka.id = t.kategori_dana_asal_id
  JOIN m_kategori_dana kt ON kt.id = t.kategori_dana_tujuan_id`

function mapTransferRow(row) {
  return {
    id: String(row.id),
    date: row.tanggal,
    fromCategoryId: mapCategoryApiId(row.kategori_dana_asal_id),
    fromCategoryLabel: row.asal_nama,
    toCategoryId: mapCategoryApiId(row.kategori_dana_tujuan_id),
    toCategoryLabel: row.tujuan_nama,
    amount: toRupiahInteger(row.nominal, 'Nominal transfer'),
    note: row.keterangan || '',
    createdBy: row.created_by_nama || '',
  }
}

// Daftar transfer pada rentang tanggal inklusif, untuk catatan transfer internal di laporan.
export async function findTransfersInRange(db, startDate, endDate) {
  const [rows] = await db.query(
    `${TRANSFER_SELECT}
     WHERE t.tanggal >= ? AND t.tanggal <= ?
     ORDER BY t.tanggal ASC, t.id ASC`,
    [startDate, endDate]
  )
  return rows.map(mapTransferRow)
}

// Data access layer transfer dana antar kategori (t_transfer_dana).
// Saldo kategori diperbarui oleh trigger trg_t_transfer_dana_saldo dan dijaga tidak negatif oleh database.
export function createTransferRepository(db = getDefaultDatabasePool()) {
  return {
    async findAll() {
      const [rows] = await db.query(`${TRANSFER_SELECT} ORDER BY t.tanggal DESC, t.id DESC`)
      return rows.map(mapTransferRow)
    },

    async insert({ fromCategoryId, toCategoryId, amount, date, note }, auditUserId = null) {
      const fromDbId = resolveCategoryDbId(fromCategoryId)
      const toDbId = resolveCategoryDbId(toCategoryId)
      const categoryIds = [...new Set([fromDbId, toDbId].filter(Boolean))]
      if (categoryIds.length !== 2) {
        throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana asal atau tujuan tidak ditemukan atau tidak aktif.')
      }

      try {
        const userId =
          auditUserId !== null && auditUserId !== undefined
            ? Number(auditUserId)
            : await resolveAuditPenggunaId(db)

        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const placeholders = categoryIds.map(() => '?').join(', ')
            const [categoryRows] = await conn.query(
              `SELECT id FROM m_kategori_dana WHERE id IN (${placeholders}) AND aktif = 1`,
              categoryIds
            )
            if (categoryRows.length !== 2) {
              throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana asal atau tujuan tidak ditemukan atau tidak aktif.')
            }

            const [insertResult] = await conn.query(
              `INSERT INTO t_transfer_dana (
                 kategori_dana_asal_id, kategori_dana_tujuan_id, pengguna_id, nominal, tanggal, keterangan, created_by
               )
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [fromDbId, toDbId, userId, amount, date, note || null, userId]
            )
            const [rows] = await conn.query(`${TRANSFER_SELECT} WHERE t.id = ?`, [insertResult.insertId])
            return mapTransferRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async deleteById(rawId, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return false
      try {
        const userId =
          auditUserId !== null && auditUserId !== undefined
            ? Number(auditUserId)
            : await resolveAuditPenggunaId(db)

        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(`DELETE FROM t_transfer_dana WHERE id = ?`, [Number(rawId)])
            return result.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultTransferRepository = createTransferRepository()
