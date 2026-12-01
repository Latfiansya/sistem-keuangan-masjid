import { getDefaultDatabasePool, toBool, withDatabaseClient, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import {
  ALLOWED_CATEGORY_COLORS,
  mapCategoryApiId,
  mapDbErrorToHttpError,
  resolveAuditPenggunaId,
  resolveCategoryColor,
  resolveCategoryDbId,
  toRupiahInteger,
} from '../utils/financeMapping.js'
import { RECEIPT_NUMBER_LOCK_KEY, insertReceiptInTransaction } from './receiptRepository.js'

function buildInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'AD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function mapCategoryRow(row) {
  const dbId = Number(row.kategori_dana_id ?? row.id)
  const opening =
    toRupiahInteger(row.saldo_awal, 'Saldo awal') +
    toRupiahInteger(row.transfer_masuk ?? 0, 'Transfer masuk') -
    toRupiahInteger(row.transfer_keluar ?? 0, 'Transfer keluar')
  const income = toRupiahInteger(row.total_masuk ?? 0, 'Total masuk')
  const expense = toRupiahInteger(row.total_keluar ?? 0, 'Total keluar')
  const closingBalance =
    row.saldo_terkini !== undefined
      ? toRupiahInteger(row.saldo_terkini, 'Saldo akhir')
      : opening + income - expense

  return {
    dbId,
    id: mapCategoryApiId(dbId),
    label: row.nama_kategori,
    color: resolveCategoryColor(dbId, row.nama_kategori),
    openingBalance: opening,
    income,
    expense,
    closingBalance,
  }
}

function mapTransactionRow(row, { includeCreatedBy = false } = {}) {
  const mapped = {
    id: String(row.id),
    date: row.tanggal,
    categoryId: mapCategoryApiId(row.kategori_dana_id),
    type: row.jenis === 'MASUK' ? 'income' : 'expense',
    description: row.uraian,
    amount: toRupiahInteger(row.nominal, 'Nominal transaksi'),
    notes: row.keterangan || '',
  }
  if (includeCreatedBy) {
    mapped.createdByName = row.created_by_nama || ''
  }
  return mapped
}

async function resolveUserId(db, auditUserId) {
  return auditUserId !== null && auditUserId !== undefined
    ? Number(auditUserId)
    : await resolveAuditPenggunaId(db)
}

// Data access layer keuangan pengurus menggunakan MariaDB.
export function createAdminFinanceRepository(db = getDefaultDatabasePool()) {
  return {
    getAllowedColors() {
      return [...ALLOWED_CATEGORY_COLORS]
    },

    async getDashboardData() {
      const { userRows, saldoRows, recentRows, latestDateRows } = await withDatabaseClient(db, async (conn) => {
        const [userResult] = await conn.query(
          `SELECT id, nama, email
           FROM m_pengguna
           WHERE status = 'Aktif'
           ORDER BY id ASC
           LIMIT 1`
        )
        const [saldoResult] = await conn.query(
          `SELECT kategori_dana_id, nama_kategori, aktif, saldo_awal,
                  total_masuk, total_keluar, transfer_masuk, transfer_keluar, saldo_terkini
           FROM v_saldo_kategori_dana
           WHERE aktif = 1
           ORDER BY kategori_dana_id ASC`
        )
        const [recentResult] = await conn.query(
          `SELECT id, DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal, jenis,
                  kategori_dana_id, uraian, nominal, keterangan
           FROM v_transaksi_lengkap
           ORDER BY tanggal DESC, id DESC
           LIMIT 5`
        )
        const [latestDateResult] = await conn.query(
          `SELECT DATE_FORMAT(MAX(tanggal), '%Y-%m-%d') AS updated_date
           FROM t_transaksi`
        )
        return {
          userRows: userResult,
          saldoRows: saldoResult,
          recentRows: recentResult,
          latestDateRows: latestDateResult,
        }
      })

      const activeUser = userRows[0]
      const account = activeUser
        ? {
            name: activeUser.nama,
            email: activeUser.email,
            initials: buildInitials(activeUser.nama),
          }
        : { name: 'Pengurus', email: '', initials: 'PG' }

      const categories = saldoRows.map((row) => {
        const mapped = mapCategoryRow(row)
        return {
          id: mapped.id,
          label: mapped.label,
          color: mapped.color,
          openingBalance: mapped.openingBalance,
          income: mapped.income,
          expense: mapped.expense,
          closingBalance: mapped.closingBalance,
        }
      })

      const totals = categories.reduce(
        (sum, category) => ({
          openingBalance: sum.openingBalance + category.openingBalance,
          income: sum.income + category.income,
          expense: sum.expense + category.expense,
          closingBalance: sum.closingBalance + category.closingBalance,
        }),
        { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 }
      )

      const recentTransactions = recentRows.map((row) => ({
        id: String(row.id),
        date: row.tanggal,
        categoryId: mapCategoryApiId(row.kategori_dana_id),
        type: row.jenis === 'MASUK' ? 'income' : 'expense',
        description: row.uraian,
        amount: toRupiahInteger(row.nominal, 'Nominal transaksi'),
        notes: row.keterangan || '',
      }))

      return {
        updatedDate: latestDateRows[0]?.updated_date || new Date().toISOString().slice(0, 10),
        account,
        categories,
        totals,
        recentTransactions,
      }
    },

    async findCategories() {
      const [rows] = await db.query(
        `SELECT kategori_dana_id, nama_kategori, aktif, saldo_awal,
                total_masuk, total_keluar, transfer_masuk, transfer_keluar, saldo_terkini
         FROM v_saldo_kategori_dana
         WHERE aktif = 1
         ORDER BY kategori_dana_id ASC`
      )
      return rows.map(mapCategoryRow)
    },

    async findCategoryById(apiId) {
      const dbId = resolveCategoryDbId(apiId)
      if (!dbId) return null

      const [rows] = await db.query(
        `SELECT kategori_dana_id, nama_kategori, aktif, saldo_awal,
                total_masuk, total_keluar, transfer_masuk, transfer_keluar, saldo_terkini
         FROM v_saldo_kategori_dana
         WHERE kategori_dana_id = ?
         LIMIT 1`,
        [dbId]
      )
      return rows[0] ? mapCategoryRow(rows[0]) : null
    },

    async insertCategory({ label }, auditUserId = null) {
      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [insertResult] = await conn.query(
              `INSERT INTO m_kategori_dana (nama_kategori, saldo_awal, created_by)
               VALUES (?, 0, ?)`,
              [label, userId]
            )
            const [rows] = await conn.query(
              `SELECT id, nama_kategori, saldo_awal, saldo_terkini
               FROM m_kategori_dana
               WHERE id = ?
               LIMIT 1`,
              [insertResult.insertId]
            )
            return mapCategoryRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async updateCategoryById(apiId, { label }, auditUserId = null) {
      const dbId = resolveCategoryDbId(apiId)
      if (!dbId) return null

      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [updateResult] = await conn.query(
              `UPDATE m_kategori_dana
               SET nama_kategori = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [label, userId, dbId]
            )
            if (updateResult.affectedRows === 0) return null

            const [viewRows] = await conn.query(
              `SELECT kategori_dana_id, nama_kategori, aktif, saldo_awal,
                      total_masuk, total_keluar, transfer_masuk, transfer_keluar, saldo_terkini
               FROM v_saldo_kategori_dana
               WHERE kategori_dana_id = ?
               LIMIT 1`,
              [dbId]
            )
            return viewRows[0] ? mapCategoryRow(viewRows[0]) : null
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async hasCategoryUsage(apiId) {
      const dbId = resolveCategoryDbId(apiId)
      if (!dbId) return false

      const [rows] = await db.query(
        `SELECT (
           EXISTS (SELECT 1 FROM t_transaksi WHERE kategori_dana_id = ?)
           OR EXISTS (
             SELECT 1 FROM t_transfer_dana
             WHERE kategori_dana_asal_id = ? OR kategori_dana_tujuan_id = ?
           )
         ) AS is_used`,
        [dbId, dbId, dbId]
      )
      return toBool(rows[0]?.is_used)
    },

    async deleteCategoryById(apiId, auditUserId = null) {
      const dbId = resolveCategoryDbId(apiId)
      if (!dbId) return false

      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const [result] = await conn.query(`DELETE FROM m_kategori_dana WHERE id = ?`, [dbId])
            return result.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async getReportMetadata() {
      const { userRows, categories, coverageRows } = await withDatabaseClient(db, async (conn) => {
        const [userResult] = await conn.query(
          `SELECT id, nama, email
           FROM m_pengguna
           WHERE status = 'Aktif'
           ORDER BY id ASC
           LIMIT 1`
        )
        const [catResult] = await conn.query(
          `SELECT kategori_dana_id, nama_kategori, aktif, saldo_awal,
                  total_masuk, total_keluar, transfer_masuk, transfer_keluar, saldo_terkini
           FROM v_saldo_kategori_dana
           WHERE aktif = 1
           ORDER BY kategori_dana_id ASC`
        )
        const [coverageResult] = await conn.query(
          `SELECT DATE_FORMAT(MIN(tanggal), '%Y-%m-%d') AS min_date,
                  DATE_FORMAT(MAX(tanggal), '%Y-%m-%d') AS max_date,
                  COUNT(*) AS total_count
           FROM t_transaksi`
        )
        return {
          userRows: userResult,
          categories: catResult.map(mapCategoryRow),
          coverageRows: coverageResult,
        }
      })

      const activeUser = userRows[0]
      const account = activeUser
        ? {
            name: activeUser.nama,
            email: activeUser.email,
            initials: buildInitials(activeUser.nama),
          }
        : { name: 'Pengurus', email: '', initials: 'PG' }

      const minDate = coverageRows[0]?.min_date || new Date().toISOString().slice(0, 10)
      const maxDate = coverageRows[0]?.max_date || minDate
      const historicalTransactionCount = Number(coverageRows[0]?.total_count ?? 0)

      return {
        updatedDate: maxDate,
        account,
        categories,
        coverage: { startDate: minDate, endDate: maxDate },
        historicalTransactionCount,
      }
    },

    async queryFinanceReport({ startDate, endDate, categoryApiId, type, query, page, pageSize }) {
      const metadata = await this.getReportMetadata()
      const whereParts = ['tanggal >= ?', 'tanggal <= ?']
      const params = [startDate, endDate]

      if (categoryApiId) {
        const dbCategoryId = resolveCategoryDbId(categoryApiId)
        if (!dbCategoryId) {
          throw createHttpError(400, 'BAD_REQUEST', 'Kategori filter tidak ditemukan.')
        }
        params.push(dbCategoryId)
        whereParts.push('kategori_dana_id = ?')
      }

      if (type) {
        params.push(type === 'income' ? 'MASUK' : 'KELUAR')
        whereParts.push('jenis = ?')
      }

      if (query) {
        const likeTerm = `%${query}%`
        params.push(likeTerm, likeTerm)
        whereParts.push("(uraian LIKE ? OR COALESCE(keterangan, '') LIKE ?)")
      }

      const whereSql = whereParts.join(' AND ')

      const [summaryRows] = await db.query(
        `SELECT COUNT(*) AS count,
                COALESCE(SUM(CASE WHEN jenis = 'MASUK' THEN nominal ELSE 0 END), 0) AS total_income,
                COALESCE(SUM(CASE WHEN jenis = 'KELUAR' THEN nominal ELSE 0 END), 0) AS total_expense
         FROM t_transaksi
         WHERE ${whereSql}`,
        params
      )

      const totalItems = Number(summaryRows[0]?.count ?? 0)
      const summary = {
        count: totalItems,
        income: toRupiahInteger(summaryRows[0]?.total_income ?? 0, 'Total pemasukan'),
        expense: toRupiahInteger(summaryRows[0]?.total_expense ?? 0, 'Total pengeluaran'),
      }

      let pagination = null
      let limitValue = 1000
      let offsetValue = 0

      if (page !== undefined || pageSize !== undefined) {
        const isAll = String(pageSize).toLowerCase() === 'all'
        const resolvedSize = isAll ? Math.max(totalItems, 1) : Number(pageSize)
        const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / resolvedSize))
        const currentPage = Math.min(page, totalPages)
        offsetValue = isAll ? 0 : (currentPage - 1) * resolvedSize
        limitValue = resolvedSize

        pagination = {
          page: currentPage,
          pageSize: isAll ? 'all' : resolvedSize,
          totalItems,
          totalPages,
        }
      }

      const trxParams = [...params, limitValue, offsetValue]
      const [trxRows] = await db.query(
        `SELECT id, DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal, kategori_dana_id,
                jenis, uraian, nominal, keterangan, created_by_nama
         FROM t_transaksi
         WHERE ${whereSql}
         ORDER BY tanggal ASC, id ASC
         LIMIT ? OFFSET ?`,
        trxParams
      )

      const startMonth = `${startDate.slice(0, 7)}-01`
      const endMonth = `${endDate.slice(0, 7)}-01`
      const [recapRows] = await db.query(
        `SELECT DATE_FORMAT(bulan, '%Y-%m') AS month_key,
                kategori_dana_id,
                nama_kategori,
                saldo_awal_bulan,
                total_masuk,
                total_keluar,
                saldo_akhir_bulan
         FROM v_rekap_bulanan_per_dana
         WHERE bulan >= ? AND bulan <= ?
         ORDER BY bulan ASC, kategori_dana_id ASC`,
        [startMonth, endMonth]
      )

      const recapByMonth = new Map()
      for (const row of recapRows) {
        if (!recapByMonth.has(row.month_key)) {
          recapByMonth.set(row.month_key, [])
        }
        recapByMonth.get(row.month_key).push({
          id: mapCategoryApiId(row.kategori_dana_id),
          label: row.nama_kategori,
          color: resolveCategoryColor(row.kategori_dana_id, row.nama_kategori),
          openingBalance: toRupiahInteger(row.saldo_awal_bulan, 'Saldo awal bulan'),
          income: toRupiahInteger(row.total_masuk, 'Pemasukan bulan'),
          expense: toRupiahInteger(row.total_keluar, 'Pengeluaran bulan'),
          closingBalance: toRupiahInteger(row.saldo_akhir_bulan, 'Saldo akhir bulan'),
        })
      }

      const monthlyRecap = [...recapByMonth.entries()].map(([month, monthCategories]) => ({
        month,
        categories: monthCategories,
        totals: monthCategories.reduce(
          (sum, cat) => ({
            openingBalance: sum.openingBalance + cat.openingBalance,
            income: sum.income + cat.income,
            expense: sum.expense + cat.expense,
            closingBalance: sum.closingBalance + cat.closingBalance,
          }),
          { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 }
        ),
      }))

      const transactions = trxRows.map((row) => mapTransactionRow(row, { includeCreatedBy: true }))

      return {
        ...metadata,
        transactions,
        summary,
        monthlyRecap,
        pagination,
      }
    },

    async findTransactionById(rawId) {
      if (!/^\d+$/.test(String(rawId))) return null
      const trxId = Number(rawId)

      const [rows] = await db.query(
        `SELECT id, kategori_dana_id, pengguna_id,
                jenis, nama_kategori, uraian, nominal, keterangan,
                DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal,
                created_by_nama
         FROM t_transaksi
         WHERE id = ?
         LIMIT 1`,
        [trxId]
      )

      const row = rows[0]
      if (!row) return null

      return mapTransactionRow(row, { includeCreatedBy: true })
    },

    async insertTransaction(payload, auditUserId = null) {
      const dbCategoryId = resolveCategoryDbId(payload.categoryId)
      if (!dbCategoryId) {
        throw createHttpError(400, 'BAD_REQUEST', 'Pilih kategori dana yang tersedia.')
      }

      try {
        const userId = await resolveUserId(db, auditUserId)
        const txOptions =
          payload.createReceipt === true ? { advisoryLockKey: RECEIPT_NUMBER_LOCK_KEY } : {}

        return await withDatabaseTransaction(
          db,
          async (conn) => {
            // Baca m_kategori_dana di statement terpisah sebelum INSERT t_transaksi agar tidak memicu error 1442 MariaDB.
            const [catRows] = await conn.query(
              `SELECT id, nama_kategori FROM m_kategori_dana WHERE id = ? LIMIT 1`,
              [dbCategoryId]
            )
            if (!catRows[0]) {
              throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana tidak ditemukan.')
            }

            const dbJenis = payload.type === 'income' ? 'MASUK' : 'KELUAR'
            const [insertResult] = await conn.query(
              `INSERT INTO t_transaksi (
                 kategori_dana_id, pengguna_id, jenis, nama_kategori, uraian, nominal, keterangan, tanggal, created_by
               )
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                dbCategoryId,
                userId,
                dbJenis,
                catRows[0].nama_kategori,
                payload.description,
                payload.amount,
                String(payload.notes ?? '').trim() || null,
                payload.date,
                userId,
              ]
            )

            const [trxRows] = await conn.query(
              `SELECT id, kategori_dana_id, jenis, uraian, nominal, keterangan,
                      DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal
               FROM t_transaksi
               WHERE id = ?
               LIMIT 1`,
              [insertResult.insertId]
            )
            const transaction = mapTransactionRow(trxRows[0])

            if (payload.createReceipt === true) {
              const isExpense = payload.type === 'expense'
              const receipt = await insertReceiptInTransaction(conn, {
                transactionId: trxRows[0].id,
                type: isExpense ? 'pengeluaran' : 'pemasukan',
                payer: payload.receiptPayer || (isExpense ? 'Penerima' : 'Hamba Allah'),
                purpose: payload.description,
                method: payload.receiptPaymentMethod || 'Tunai',
                amount: payload.amount,
                date: payload.date,
                userId,
              })
              return { ...transaction, receipt }
            }

            return transaction
          },
          userId,
          txOptions
        )
      } catch (error) {
        if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
          throw createHttpError(409, 'CONFLICT', 'Nomor kwitansi bentrok dengan kwitansi lain. Silakan simpan ulang.')
        }
        throw mapDbErrorToHttpError(error)
      }
    },

    async updateTransactionById(rawId, changes, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return null
      const trxId = Number(rawId)
      const dbCategoryId = resolveCategoryDbId(changes.categoryId)
      if (!dbCategoryId) {
        throw createHttpError(400, 'BAD_REQUEST', 'Pilih kategori dana yang tersedia.')
      }

      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            // Baca m_kategori_dana di statement terpisah sebelum UPDATE t_transaksi agar bebas error 1442 MariaDB.
            const [catRows] = await conn.query(
              `SELECT id, nama_kategori FROM m_kategori_dana WHERE id = ? LIMIT 1`,
              [dbCategoryId]
            )
            if (!catRows[0]) {
              throw createHttpError(400, 'BAD_REQUEST', 'Kategori dana tidak ditemukan.')
            }

            const [updateResult] = await conn.query(
              `UPDATE t_transaksi
               SET kategori_dana_id = ?,
                   nama_kategori = ?,
                   uraian = ?,
                   nominal = ?,
                   keterangan = ?,
                   tanggal = ?,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE id = ?`,
              [
                dbCategoryId,
                catRows[0].nama_kategori,
                changes.description,
                changes.amount,
                String(changes.notes ?? '').trim() || null,
                changes.date,
                userId,
                trxId,
              ]
            )
            if (updateResult.affectedRows === 0) return null

            const [rows] = await conn.query(
              `SELECT id, kategori_dana_id, jenis, uraian, nominal, keterangan,
                      DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal
               FROM t_transaksi
               WHERE id = ?
               LIMIT 1`,
              [trxId]
            )
            if (!rows[0]) return null

            return mapTransactionRow(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async deleteTransactionById(rawId, auditUserId = null) {
      if (!/^\d+$/.test(String(rawId))) return false
      const trxId = Number(rawId)

      try {
        const userId = await resolveUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            // Lepaskan relasi transaksi pada riwayat konfirmasi infaq (ck_t_konfirmasi_infaq_verifikasi mengizinkan transaksi_id NULL)
            // agar transaksi hasil verifikasi infaq dapat dihapus dari Detail Transaksi tanpa terhalang ON DELETE RESTRICT.
            await conn.query(
              `UPDATE t_konfirmasi_infaq
               SET transaksi_id = NULL,
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?
               WHERE transaksi_id = ?`,
              [userId, trxId]
            )

            const [deleteResult] = await conn.query(`DELETE FROM t_transaksi WHERE id = ?`, [trxId])
            return deleteResult.affectedRows > 0
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultAdminFinanceRepository = createAdminFinanceRepository()
