import { getDefaultDatabasePool, toBool, withDatabaseClient } from '../config/database.js'
import {
  mapCategoryApiId,
  resolveCategoryColor,
  toRupiahInteger,
} from '../utils/financeMapping.js'
import { findTransfersInRange } from './transferRepository.js'

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

function formatMonthLabel(monthKey) {
  const [year, month] = String(monthKey).split('-')
  const monthIndex = Number(month) - 1
  const label = INDONESIAN_MONTHS[monthIndex]
  return label ? `${label} ${year}` : monthKey
}

function getMonthCalendarRange(monthKey) {
  const [year, month] = String(monthKey).split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  }
}

// Data access layer laporan keuangan publik dari MariaDB.
export function createFinanceReportRepository(db = getDefaultDatabasePool()) {
  return {
    async findFinanceReportMetadata() {
      const { profilRows, rangeRows, monthsRows, categoriesRows } = await withDatabaseClient(db, async (conn) => {
        const [profilResult] = await conn.query(
          `SELECT nama_masjid FROM m_profil_masjid WHERE id = 1 LIMIT 1`
        )
        const [rangeResult] = await conn.query(
          `SELECT DATE_FORMAT(MIN(tanggal), '%Y-%m-01') AS coverage_start,
                  DATE_FORMAT(LAST_DAY(MAX(tanggal)), '%Y-%m-%d') AS coverage_end,
                  DATE_FORMAT(MAX(tanggal), '%Y-%m') AS latest_month
           FROM t_transaksi`
        )
        const [monthsResult] = await conn.query(
          `SELECT DISTINCT DATE_FORMAT(tanggal, '%Y-%m') AS month_key
           FROM t_transaksi
           ORDER BY month_key ASC`
        )
        let categoriesResult
        try {
          ;[categoriesResult] = await conn.query(
            `SELECT id, nama_kategori, warna, saldo_awal
             FROM m_kategori_dana
             WHERE aktif = 1
             ORDER BY id ASC`
          )
        } catch (error) {
          const isBadWarna =
            (error?.errno === 1054 || error?.code === 'ER_BAD_FIELD_ERROR') &&
            `${error?.sqlMessage || ''} ${error?.message || ''}`.toLowerCase().includes('warna')
          if (!isBadWarna) throw error
          ;[categoriesResult] = await conn.query(
            `SELECT id, nama_kategori, saldo_awal
             FROM m_kategori_dana
             WHERE aktif = 1
             ORDER BY id ASC`
          )
        }
        return {
          profilRows: profilResult,
          rangeRows: rangeResult,
          monthsRows: monthsResult,
          categoriesRows: categoriesResult,
        }
      })

      const coverageStart = rangeRows[0]?.coverage_start || null
      const coverageEnd = rangeRows[0]?.coverage_end || null
      const latestMonth = rangeRows[0]?.latest_month || null
      const defaultRange = latestMonth ? getMonthCalendarRange(latestMonth) : null

      return {
        name: profilRows[0]?.nama_masjid || 'Masjid Al-Hidayah',
        coverage: coverageStart && coverageEnd
          ? { startDate: coverageStart, endDate: coverageEnd }
          : null,
        defaultRange,
        months: monthsRows.map((row) => ({
          id: row.month_key,
          label: formatMonthLabel(row.month_key),
        })),
        categories: categoriesRows.map((row) => ({
          dbId: Number(row.id),
          id: mapCategoryApiId(row.id),
          label: row.nama_kategori,
          color: resolveCategoryColor(row.id, row.nama_kategori, row.warna),
          openingBalance: toRupiahInteger(row.saldo_awal, 'Saldo awal kategori'),
        })),
      }
    },

    async findFinanceReportForRange({ startDate, endDate }) {
      const metadata = await this.findFinanceReportMetadata()

      if (!metadata.coverage) {
        return {
          ...metadata,
          transactions: [],
          transfers: [],
          priorMutationsByCategory: new Map(),
        }
      }

      const { priorTrxRows, priorTransferInRows, priorTransferOutRows, rangeTrxRows, transfers } =
        await withDatabaseClient(db, async (conn) => {
          const [priorTrxResult] = await conn.query(
            `SELECT kategori_dana_id,
                    COALESCE(SUM(CASE WHEN jenis = 'MASUK' THEN nominal ELSE 0 END), 0) AS total_masuk,
                    COALESCE(SUM(CASE WHEN jenis = 'KELUAR' THEN nominal ELSE 0 END), 0) AS total_keluar
             FROM t_transaksi
             WHERE tanggal < ?
             GROUP BY kategori_dana_id`,
            [startDate]
          )
          const [priorTransferInResult] = await conn.query(
            `SELECT kategori_dana_tujuan_id AS kategori_dana_id,
                    COALESCE(SUM(nominal), 0) AS total_transfer_masuk
             FROM t_transfer_dana
             WHERE tanggal < ?
             GROUP BY kategori_dana_tujuan_id`,
            [startDate]
          )
          const [priorTransferOutResult] = await conn.query(
            `SELECT kategori_dana_asal_id AS kategori_dana_id,
                    COALESCE(SUM(nominal), 0) AS total_transfer_keluar
             FROM t_transfer_dana
             WHERE tanggal < ?
             GROUP BY kategori_dana_asal_id`,
            [startDate]
          )
          const [rangeTrxResult] = await conn.query(
            `SELECT id, kategori_dana_id, jenis, uraian, nominal,
                    DATE_FORMAT(tanggal, '%Y-%m-%d') AS tanggal
             FROM t_transaksi
             WHERE tanggal >= ? AND tanggal <= ?
             ORDER BY tanggal ASC, id ASC`,
            [startDate, endDate]
          )
          const transferRows = await findTransfersInRange(conn, startDate, endDate)
          return {
            priorTrxRows: priorTrxResult,
            priorTransferInRows: priorTransferInResult,
            priorTransferOutRows: priorTransferOutResult,
            rangeTrxRows: rangeTrxResult,
            transfers: transferRows,
          }
        })

      const priorMutationsByCategory = new Map()
      const ensurePrior = (dbId) => {
        if (!priorMutationsByCategory.has(dbId)) {
          priorMutationsByCategory.set(dbId, { net: 0 })
        }
        return priorMutationsByCategory.get(dbId)
      }

      for (const row of priorTrxRows) {
        const entry = ensurePrior(Number(row.kategori_dana_id))
        entry.net +=
          toRupiahInteger(row.total_masuk, 'Total masuk sebelum periode') -
          toRupiahInteger(row.total_keluar, 'Total keluar sebelum periode')
      }
      for (const row of priorTransferInRows) {
        const entry = ensurePrior(Number(row.kategori_dana_id))
        entry.net += toRupiahInteger(row.total_transfer_masuk, 'Total transfer masuk')
      }
      for (const row of priorTransferOutRows) {
        const entry = ensurePrior(Number(row.kategori_dana_id))
        entry.net -= toRupiahInteger(row.total_transfer_keluar, 'Total transfer keluar')
      }

      const transactions = rangeTrxRows.map((row) => ({
        id: String(row.id),
        date: row.tanggal,
        type: row.jenis === 'MASUK' ? 'income' : 'expense',
        description: row.uraian,
        categoryId: mapCategoryApiId(row.kategori_dana_id),
        amount: toRupiahInteger(row.nominal, 'Nominal transaksi'),
      }))

      return {
        ...metadata,
        priorMutationsByCategory,
        transactions,
        transfers,
      }
    },

    async findPublicReportEnabled() {
      const [rows] = await db.query(
        `SELECT laporan_publik_aktif
         FROM m_pengaturan_website
         WHERE id = 1
         LIMIT 1`
      )
      if (!rows.length || rows[0].laporan_publik_aktif === null || rows[0].laporan_publik_aktif === undefined) {
        return true
      }
      return toBool(rows[0].laporan_publik_aktif)
    },

    async findReportAccessPasswordHash() {
      const [rows] = await db.query(
        `SELECT kode_akses_laporan
         FROM m_pengaturan_website
         WHERE id = 1
         LIMIT 1`
      )
      const stored = rows[0]?.kode_akses_laporan?.trim() || ''
      return /^(scrypt\$|\$2[aby]\$\d{2}\$)/.test(stored) ? stored : ''
    },
  }
}

export const defaultFinanceReportRepository = createFinanceReportRepository()
