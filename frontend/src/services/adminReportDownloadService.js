import { buildAdminMonthlyRecap, dayBefore, filterAdminFinanceTransactions, filterTransfersInRange, sumCategoryTransfers, summarizeAdminFinanceTransactions } from './adminFinanceReportService.js'
import { createReportSheetsExport, validateExportSheets } from './reportExportService.js'
import { getAdminHistoricalTransactions } from './adminTransactionData.js'
import { getMonthRange, validateReportRange } from '../utils/reportCalculations.js'
import { formatReportMonth } from '../utils/reportFormatters.js'
import { REPORT_SHEET_LAYOUT } from '../utils/reportPagination.js'
import { dataSource } from '../utils/env.js'

export const ADMIN_REPORT_PAGE = Object.freeze({ width: 794, height: 1123 })
export const adminReportOrientations = [
  { id: 'portrait', label: 'Potret', description: 'Ringkas / per bagian (A4 210 × 297 mm)' },
  { id: 'landscape', label: 'Lanskap', description: 'Pemasukan & pengeluaran berdampingan (A4 297 × 210 mm)' },
]
export const adminReportTypes = [
  { id: 'income', label: 'Kas Masuk', description: 'Seluruh transaksi pemasukan dalam periode' },
  { id: 'expense', label: 'Kas Keluar', description: 'Seluruh transaksi pengeluaran dalam periode' },
  { id: 'monthly', label: 'Rekap Bulanan', description: 'Rekap setiap bulan dan kategori dana' },
]

export function getAdminDownloadDefaults(report) {
  return {
    range: getAdminDownloadDefaultRange(report),
    periodMode: 'months',
    preset: 'week',
    types: ['monthly'],
    categoryId: '',
    orientation: 'portrait',
    format: 'pdf',
  }
}

export function validateAdminDownloadSettings(settings) {
  if (!settings || !['preset', 'months', 'dates'].includes(settings.periodMode)) throw new Error('Pilih mode periode laporan.')
  validateReportRange(settings.range)
  const orientation = settings.orientation ?? 'portrait'
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('Pilih orientasi potret atau lanskap.')
  if (settings.categoryId !== undefined && typeof settings.categoryId !== 'string') throw new Error('Kategori dana tidak valid.')
  if (orientation === 'portrait') {
    if (!Array.isArray(settings.types) || !settings.types.length || settings.types.some((id) => !adminReportTypes.some((type) => type.id === id))) {
      throw new Error('Pilih minimal satu jenis laporan yang tersedia.')
    }
  } else if (settings.types !== undefined && (!Array.isArray(settings.types) || settings.types.some((id) => !adminReportTypes.some((type) => type.id === id)))) {
    throw new Error('Jenis laporan tidak tersedia.')
  }
  if (!['pdf', 'png'].includes(settings.format)) throw new Error('Pilih format PDF atau PNG.')
}

export function getAdminDownloadDefaultRange(report) {
  const latest = report.transactions.map((item) => item.date).sort().at(-1) || report.updatedDate
  return getMonthRange(latest.slice(0, 7))
}

export function getAdminDownloadMonthRange(start, end) {
  const range = { startDate: getMonthRange(start).startDate, endDate: getMonthRange(end).endDate }
  validateReportRange(range)
  return range
}

function sumBalances(categories) {
  return categories.reduce((total, item) => Object.fromEntries(Object.keys(total).map((key) => [key, total[key] + item[key]])), { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 })
}

function slugifyCategory(label = '') {
  return String(label)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export function buildAdminDownloadDocument(report, range, types = [], { categoryId = '', orientation = 'portrait' } = {}) {
  validateReportRange(range)
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('Pilih orientasi potret atau lanskap.')
  const selected = adminReportTypes.filter((type) => types.includes(type.id))
  if (orientation === 'portrait' && !selected.length) throw new Error('Pilih minimal satu jenis laporan.')
  const selectedCategory = categoryId
    ? report.categories.find((category) => category.id === categoryId)
    : null
  if (categoryId && !selectedCategory) throw new Error('Kategori dana yang dipilih tidak ditemukan.')
  const targetCategories = selectedCategory ? [selectedCategory] : report.categories
  const transactions = filterAdminFinanceTransactions(report, { range, categoryId: selectedCategory?.id || '', sortOrder: 'asc' })
  const categories = targetCategories.map((category) => {
    const source = report.transactions.filter((item) => item.categoryId === category.id)
    const prior = summarizeAdminFinanceTransactions(source.filter((item) => item.date < range.startDate))
    const current = summarizeAdminFinanceTransactions(transactions.filter((item) => item.categoryId === category.id))
    const openingBalance = report.historyOpeningBalances[category.id] + prior.income - prior.expense + sumCategoryTransfers(report.transfers, category.id, { to: dayBefore(range.startDate) })
    const transferNet = sumCategoryTransfers(report.transfers, category.id, { from: range.startDate, to: range.endDate })
    return { ...category, openingBalance, ...current, closingBalance: openingBalance + current.income - current.expense + transferNet }
  })
  const totals = sumBalances(categories)
  const historical = getAdminHistoricalTransactions(report)
  const balanceStart = getMonthRange((historical[0]?.date || report.coverage.startDate).slice(0, 7)).startDate
  const beforeCoverage = range.startDate < balanceStart
  // Saldo di luar awal cakupan tidak direkayasa sebagai saldo historis yang diketahui.
  if (beforeCoverage) {
    for (const category of categories) { category.openingBalance = null; category.closingBalance = null }
    totals.openingBalance = null; totals.closingBalance = null
  }
  const sections = orientation === 'landscape'
    ? []
    : selected.map((type) => {
      let rows
      if (['income', 'expense'].includes(type.id)) {
        rows = transactions.filter((item) => item.type === type.id).map((item) => ({ ...item, key: item.id, kind: 'transaction' }))
      } else {
        rows = buildAdminMonthlyRecap(report, range, 'asc', { categoryId: selectedCategory?.id || '' }).flatMap(({ month, categories: monthCategories, totals: monthTotals }) => {
          const categoryRows = monthCategories.map((category) => ({ ...category, ...(month < balanceStart.slice(0, 7) ? { openingBalance: null, closingBalance: null } : {}), key: `${month}-${category.id}`, month, kind: 'monthly' }))
          if (selectedCategory) return categoryRows
          return [
            ...categoryRows,
            { ...monthTotals, ...(month < balanceStart.slice(0, 7) ? { openingBalance: null, closingBalance: null } : {}), key: `${month}-total`, month, label: 'TOTAL', kind: 'monthly', total: true },
          ]
        })
      }
      return { ...type, rows }
    })
  const rangeTransfers = filterTransfersInRange(report.transfers, range)
  const transfers = selectedCategory
    ? rangeTransfers.filter((item) => item.fromCategoryId === selectedCategory.id || item.toCategoryId === selectedCategory.id)
    : rangeTransfers
  return {
    name: report.name || 'Masjid Al-Hidayah',
    range: { ...range },
    categoryId: selectedCategory?.id || '',
    categoryLabel: selectedCategory?.label || '',
    categories,
    transactions,
    totals,
    sections,
    transfers,
    sessionChangeCount: report.sessionChangeCount,
    coverage: { ...report.coverage },
    note: beforeCoverage
      ? 'Awal periode mendahului data tercatat; saldo awal/akhir tidak tersedia. Nominal hanya mencakup transaksi yang tersedia.'
      : 'Saldo dihitung dari saldo awal historis dan transaksi aktif.',
  }
}

// Memetakan dokumen unduhan admin ke kontrak ReportSheet agar berbagi template A4 lanskap dengan laporan publik.
export function buildAdminLandscapeReport(doc) {
  return {
    status: 'ready',
    name: doc.name || 'Masjid Al-Hidayah',
    range: { ...doc.range },
    categoryLabel: doc.categoryLabel || '',
    transactions: doc.transactions,
    summary: {
      rows: doc.categories,
      totals: { ...doc.totals },
      transfers: doc.transfers || [],
    },
  }
}

// Tinggi baris berasal dari DOM dengan font dan lebar A4 yang sama dengan pratinjau.
export function paginateAdminDownload(document, measurements) {
  const pages = []
  for (const section of document.sections) {
    const measure = measurements[section.id]
    if (!measure || !(measure.capacity > 0) || measure.heights.length !== section.rows.length) throw new Error('Layout laporan belum siap.')
    const regularCapacity = measure.capacity
    const firstPageCapacity = measure.firstPageCapacity === undefined ? regularCapacity : measure.firstPageCapacity
    const lastPageCapacity = measure.lastPageCapacity === undefined ? regularCapacity : measure.lastPageCapacity
    const singlePageCapacity = measure.singlePageCapacity === undefined
      ? Math.min(firstPageCapacity, lastPageCapacity)
      : measure.singlePageCapacity
    if (!(firstPageCapacity > 0) || !(lastPageCapacity > 0) || !(singlePageCapacity > 0)) {
      throw new Error('Layout laporan belum siap.')
    }
    const lastIndex = section.rows.length - 1
    for (const [index, height] of measure.heights.entries()) {
      const limit = section.rows.length === 1
        ? singlePageCapacity
        : index === 0
          ? firstPageCapacity
          : index === lastIndex
            ? lastPageCapacity
            : regularCapacity
      if (!(height > 0) || height > limit) {
        throw new Error('Ada baris yang melebihi satu halaman A4. Periksa panjang isi transaksi.')
      }
    }
    const sectionPages = []
    if (!section.rows.length) {
      sectionPages.push({ rows: [], rowOffset: 0 })
    } else {
      let cursor = 0
      while (cursor < section.rows.length) {
        const isFirst = sectionPages.length === 0
        const pageCapacity = isFirst ? firstPageCapacity : regularCapacity
        const pageLastCapacity = isFirst ? singlePageCapacity : lastPageCapacity
        let remaining = 0
        for (let i = cursor; i < section.rows.length; i += 1) remaining += measure.heights[i]
        if (remaining <= pageLastCapacity) {
          sectionPages.push({ rows: section.rows.slice(cursor), rowOffset: cursor })
          break
        }
        let end = cursor
        let used = 0
        while (end < section.rows.length && used + measure.heights[end] <= pageCapacity) {
          used += measure.heights[end]
          end += 1
        }
        // Cegah halaman terakhir yatim tanpa baris bila seluruh sisa muat di halaman biasa tetapi melebihi ruang tfoot/catatan.
        if (end === section.rows.length && end - cursor > 1) {
          end -= 1
        }
        if (end === cursor) {
          throw new Error('Ada baris yang melebihi satu halaman A4. Periksa panjang isi transaksi.')
        }
        sectionPages.push({ rows: section.rows.slice(cursor, end), rowOffset: cursor })
        cursor = end
      }
    }
    const sectionPageCount = sectionPages.length
    for (const [index, entry] of sectionPages.entries()) {
      pages.push({
        sectionId: section.id,
        title: section.label,
        rows: entry.rows,
        rowOffset: entry.rowOffset,
        sectionPageNumber: index + 1,
        sectionPageCount,
        isSectionFirst: index === 0,
        isSectionLast: index === sectionPageCount - 1,
      })
    }
  }
  return pages.map((page, index) => ({ ...page, number: index + 1 }))
}

export function validateAdminDownloadSheets(document, pages, sheets) {
  if (!pages.length || sheets.length !== pages.length) throw new Error('Pratinjau laporan belum siap.')
  for (const section of document.sections) {
    const actual = pages.filter((page) => page.sectionId === section.id).flatMap((page) => page.rows)
    if (JSON.stringify(actual) !== JSON.stringify(section.rows)) throw new Error('Rincian pratinjau tidak sesuai data laporan.')
  }
  for (const [index, sheet] of sheets.entries()) {
    const actual = [...sheet.querySelectorAll('[data-export-row]')].map((row) => row.dataset.exportRow)
    if (!sheet.matches('.admin-download-sheet') || sheet.dataset.section !== pages[index].sectionId || JSON.stringify(actual) !== JSON.stringify(pages[index].rows.map((row) => row.key))) throw new Error('Halaman pratinjau tidak sesuai dengan data terpilih.')
    if (sheet.dataset.section === 'monthly' && typeof sheet.offsetHeight === 'number' && sheet.offsetHeight > ADMIN_REPORT_PAGE.height + 1) {
      throw new Error('Isi laporan melewati batas halaman. Buka kembali pengaturan dan coba lagi.')
    }
    const footer = sheet.querySelector('.admin-download-sheet-footer')
    if (footer) {
      const footerTop = footer.getBoundingClientRect().top + 1
      const rows = [...sheet.querySelectorAll('[data-export-row]')]
      const trailing = [
        sheet.querySelector('tfoot'),
        sheet.querySelector('.admin-download-sheet-note'),
      ].filter(Boolean)
      if ([...rows, ...trailing].some((node) => node.getBoundingClientRect().bottom > footerTop)) {
        throw new Error('Isi laporan melewati batas halaman. Buka kembali pengaturan dan coba lagi.')
      }
    }
  }
}

export function getAdminDownloadFilename(document, format, count, { orientation = 'portrait' } = {}) {
  if (!['pdf', 'png'].includes(format)) throw new Error('Format unduhan tidak valid.')
  const scope = orientation === 'landscape' ? 'lanskap' : document.sections.map((section) => section.id).join('-')
  const slug = document.categoryLabel ? slugifyCategory(document.categoryLabel) : ''
  const categoryPart = slug ? `-${slug}` : ''
  const prefix = dataSource === 'mock' ? 'laporan-admin-mock' : 'laporan-keuangan'
  return `${prefix}-${scope}${categoryPart}-${document.range.startDate}--${document.range.endDate}.${format === 'png' && count > 1 ? 'zip' : format}`
}

// Lembar Rekap Bulanan potret menggunakan tinggi auto-fit pas konten (maksimal A4 1123px).
export function resolveAdminPortraitSheetLayout(sheet) {
  if (sheet?.dataset?.section === 'monthly' && typeof sheet.offsetHeight === 'number' && sheet.offsetHeight > 0) {
    return {
      width: ADMIN_REPORT_PAGE.width,
      height: Math.max(120, Math.min(ADMIN_REPORT_PAGE.height, Math.ceil(sheet.offsetHeight))),
    }
  }
  return { ...ADMIN_REPORT_PAGE }
}

export async function createAdminReportDownload({ document, pages, sheets, format, orientation = 'portrait', signal, onProgress }) {
  if (orientation === 'landscape') {
    const landscapeReport = buildAdminLandscapeReport(document)
    validateExportSheets(landscapeReport, pages, sheets)
    return createReportSheetsExport({
      sheets,
      format,
      signal,
      onProgress,
      layout: REPORT_SHEET_LAYOUT,
      orientation: 'landscape',
      filename: getAdminDownloadFilename(document, format, pages.length, { orientation: 'landscape' }),
    })
  }
  validateAdminDownloadSheets(document, pages, sheets)
  return createReportSheetsExport({
    sheets,
    format,
    signal,
    onProgress,
    layout: ADMIN_REPORT_PAGE,
    orientation: 'portrait',
    getSheetLayout: resolveAdminPortraitSheetLayout,
    filename: getAdminDownloadFilename(document, format, pages.length),
  })
}

export const adminDownloadMonthNames = Array.from({ length: 12 }, (_, index) => formatReportMonth(`2026-${String(index + 1).padStart(2, '0')}`).split(' ')[0])
