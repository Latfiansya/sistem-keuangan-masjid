import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { mockAdminDashboard } from '../src/mocks/adminDashboard.js'
import { buildAdminFinanceReport } from '../src/services/adminFinanceReportService.js'
import { adminReportOrientations, adminReportTypes, getAdminDownloadDefaults, validateAdminDownloadSettings, ADMIN_REPORT_PAGE, buildAdminDownloadDocument, buildAdminLandscapeReport, getAdminDownloadDefaultRange, getAdminDownloadMonthRange, paginateAdminDownload, getAdminDownloadFilename, validateAdminDownloadSheets, resolveAdminPortraitSheetLayout, createAdminReportDownload } from '../src/services/adminReportDownloadService.js'
import { createReportSheetsExport, resolvePdfPageSpec } from '../src/services/reportExportService.js'

const build = (dashboard = structuredClone(mockAdminDashboard)) => buildAdminFinanceReport(dashboard)
const october = { startDate: '2026-10-01', endDate: '2026-10-31' }

test('default bulan admin terbaru, rentang bulan lintas tahun dan validasi pilihan', () => {
  const report = build()
  assert.deepEqual(getAdminDownloadDefaultRange(report), october)
  assert.deepEqual(getAdminDownloadMonthRange('2025-12', '2026-03'), { startDate: '2025-12-01', endDate: '2026-03-31' })
  assert.deepEqual(getAdminDownloadMonthRange('2024-02', '2024-02'), { startDate: '2024-02-01', endDate: '2024-02-29' })
  assert.throws(() => getAdminDownloadMonthRange('2026-05', '2026-04'), /tidak boleh/)
  assert.throws(() => getAdminDownloadMonthRange('', '2026-04'), /tidak valid/)
  assert.throws(() => buildAdminDownloadDocument(report, october, []), /minimal satu/)
  assert.throws(() => buildAdminDownloadDocument(report, october, ['unknown']), /minimal satu/)
  report.transactions.push({ date: '2027-01-01' })
  assert.deepEqual(getAdminDownloadDefaultRange(report), { startDate: '2027-01-01', endDate: '2027-01-31' })
})

test('ringkasan Oktober tepat mengikuti 13 transaksi dan saldo snapshot tanpa memakai data publik', () => {
  const report = build(), before = structuredClone(report)
  const doc = buildAdminDownloadDocument(report, october, ['monthly'])
  assert.equal(doc.transactions.length, 13)
  assert.deepEqual(doc.totals, { openingBalance: 16864200, income: 1791500, expense: 1427500, closingBalance: 17228200 })
  assert.equal(doc.sections[0].rows.length, 4)
  assert.ok(doc.categories.every((item) => item.openingBalance + item.income - item.expense === item.closingBalance))
  assert.deepEqual(report, before)
})

test('tiga bagian mencakup semua 249 transaksi unik dan rekap sepuluh bulan dari data yang sama', () => {
  const report = build()
  const doc = buildAdminDownloadDocument(report, report.coverage, ['income', 'expense', 'monthly'])
  const incoming = doc.sections.find((section) => section.id === 'income').rows
  const outgoing = doc.sections.find((section) => section.id === 'expense').rows
  const months = doc.sections.find((section) => section.id === 'monthly').rows
  assert.equal(incoming.length, 141); assert.equal(outgoing.length, 108)
  assert.equal(new Set([...incoming, ...outgoing].map((row) => row.id)).size, 249)
  assert.equal(doc.totals.income, incoming.reduce((sum, row) => sum + row.amount, 0))
  assert.equal(doc.totals.expense, outgoing.reduce((sum, row) => sum + row.amount, 0))
  assert.equal(doc.totals.closingBalance, 17228200)
  assert.equal(months.length, 40)
  assert.deepEqual(months.at(-1).closingBalance, doc.totals.closingBalance)
  assert.ok(months.every((row) => row.openingBalance + row.income - row.expense === row.closingBalance))
})

test('perubahan sesi efektif masuk ekspor tanpa memutasi fixture atau angka snapshot', () => {
  const dashboard = structuredClone(mockAdminDashboard), before = structuredClone(dashboard)
  const original = build(dashboard).transactions.find((item) => item.date.startsWith('2026-10'))
  dashboard.transactionChanges = { [original.id]: { ...original, amount: original.amount + 1000, description: 'Perubahan sesi' } }
  dashboard.sessionTransactions = [{ id: 'session-download', categoryId: 'mosque', type: 'income', date: '2026-10-21', amount: 123456, description: 'Tambahan sesi', mock: true }]
  const doc = buildAdminDownloadDocument(build(dashboard), october, ['income', 'expense'])
  assert.equal(doc.totals.closingBalance, 17228200 + 123456 + (original.type === 'income' ? 1000 : -1000))
  assert.equal(doc.transactions.length, 14)
  assert.equal(doc.sessionChangeCount, 2)
  dashboard.deletedTransactionIds = ['session-download']
  assert.equal(buildAdminDownloadDocument(build(dashboard), october, ['income']).transactions.length, 13)
  assert.deepEqual(dashboard.totals, before.totals)
  assert.deepEqual(build().transactions.find((item) => item.id === original.id), original)
})

test('rentang kosong tidak mengarang transaksi, saldo diteruskan, saldo sebelum cakupan ditandai tidak tersedia', () => {
  const report = build()
  const empty = buildAdminDownloadDocument(report, getAdminDownloadMonthRange('2027-01', '2027-01'), ['income', 'expense', 'monthly'])
  assert.equal(empty.transactions.length, 0); assert.equal(empty.totals.income, 0); assert.equal(empty.totals.expense, 0)
  assert.equal(empty.totals.openingBalance, 17228200); assert.equal(empty.totals.closingBalance, 17228200)
  assert.ok(empty.sections.every((section) => section.rows.length === 0))
  const unknown = buildAdminDownloadDocument(report, getAdminDownloadMonthRange('2025-01', '2025-01'), ['monthly'])
  assert.equal(unknown.totals.openingBalance, null); assert.equal(unknown.totals.closingBalance, null)
  const dashboard = structuredClone(mockAdminDashboard)
  dashboard.sessionTransactions = [{ id: 'before-history', categoryId: 'mosque', date: '2025-12-10', type: 'income', description: 'Mock sebelum cakupan historis', amount: 1000 }]
  const earlier = buildAdminDownloadDocument(build(dashboard), getAdminDownloadMonthRange('2025-12', '2025-12'), ['monthly'])
  assert.equal(earlier.totals.openingBalance, null)
  assert.equal(earlier.totals.closingBalance, null)
  assert.equal(earlier.totals.income, 1000)
  assert.ok(earlier.sections[0].rows.every((row) => row.openingBalance === null && row.closingBalance === null))
})

test('pagination berdasarkan tinggi baris menjaga urutan dan baris utuh, termasuk kosong dan uraian panjang', () => {
  const doc = buildAdminDownloadDocument(build(), build().coverage, ['income', 'expense', 'monthly'])
  const measures = Object.fromEntries(doc.sections.map((section) => [section.id, { capacity: 700, heights: section.rows.map((_, index) => index % 2 ? 80 : 38) }]))
  const pages = paginateAdminDownload(doc, measures)
  assert.ok(pages.length > 3)
  for (const section of doc.sections) assert.deepEqual(pages.filter((page) => page.sectionId === section.id).flatMap((page) => page.rows), section.rows)
  assert.equal(pages.at(-1).number, pages.length)
  measures.income.heights[0] = 701
  assert.throws(() => paginateAdminDownload(doc, measures), /melebihi/)
  assert.throws(() => paginateAdminDownload(doc, {}), /belum siap/)
  const empty = buildAdminDownloadDocument(build(), getAdminDownloadMonthRange('2027-01', '2027-01'), ['income'])
  assert.equal(paginateAdminDownload(empty, { income: { capacity: 700, heights: [] } }).length, 1)
})

test('nama PDF/PNG/ZIP jelas dan ekspor menolak lembar hilang, stale atau dibatalkan', async () => {
  const doc = buildAdminDownloadDocument(build(), october, ['monthly'])
  const pages = paginateAdminDownload(doc, { monthly: { capacity: 700, heights: [40, 40, 40, 40] } })
  const sheets = pages.map((page) => ({ dataset: { section: page.sectionId }, matches: () => true, querySelector: () => null, querySelectorAll: () => page.rows.map((row) => ({ dataset: { exportRow: row.key } })) }))
  assert.doesNotThrow(() => validateAdminDownloadSheets(doc, pages, sheets))
  assert.match(getAdminDownloadFilename(doc, 'pdf', 1), /monthly-2026-10-01--2026-10-31\.pdf$/)
  assert.match(getAdminDownloadFilename(doc, 'png', 1), /\.png$/)
  assert.match(getAdminDownloadFilename(doc, 'png', 2), /\.zip$/)
  assert.throws(() => validateAdminDownloadSheets(doc, pages, []), /belum siap/)
  assert.throws(() => validateAdminDownloadSheets(doc, [{ ...pages[0], rows: [] }], sheets), /tidak sesuai/)
  await assert.rejects(createAdminReportDownload({ document: doc, pages, sheets, format: 'pdf', signal: AbortSignal.abort() }), { name: 'AbortError' })
  await assert.rejects(createReportSheetsExport({ sheets: [], layout: ADMIN_REPORT_PAGE, format: 'jpg' }), /tidak valid/)
})


test('pengaturan memakai tiga jenis, format tunggal dan mode periode eksklusif; tanggal inklusif', () => {
  const report = build()
  const defaults = getAdminDownloadDefaults(report)
  assert.deepEqual(adminReportTypes.map(type=>type.id), ['income','expense','monthly'])
  assert.deepEqual(adminReportOrientations.map(item=>item.id), ['portrait','landscape'])
  assert.deepEqual(defaults, { range: october, periodMode: 'months', preset: 'week', types: ['monthly'], categoryId: '', orientation: 'portrait', format: 'pdf' })
  assert.doesNotThrow(()=>validateAdminDownloadSettings(defaults))
  assert.doesNotThrow(()=>validateAdminDownloadSettings({...defaults, orientation: 'landscape', types: [], categoryId: 'mosque'}))
  for(const patch of [{format:'zip'},{format:''},{types:[]},{types:['summary']},{orientation:'square'},{categoryId:123},{periodMode:'unknown'},{range:{startDate:'',endDate:'2026-10-15'}},{range:{startDate:'2026-10-16',endDate:'2026-10-15'}}]) assert.throws(()=>validateAdminDownloadSettings({...defaults,...patch}))
  const range={startDate:'2026-10-15',endDate:'2026-10-15'}
  const doc=buildAdminDownloadDocument(report,range,['income','expense','monthly'])
  const rows=report.transactions.filter(row=>row.date==='2026-10-15')
  assert.equal(doc.transactions.length,3)
  assert.deepEqual(doc.transactions,rows)
  assert.equal(doc.totals.income,rows.filter(row=>row.type==='income').reduce((sum,row)=>sum+row.amount,0))
  assert.equal(doc.totals.expense,rows.filter(row=>row.type==='expense').reduce((sum,row)=>sum+row.amount,0))
  assert.equal(doc.totals.closingBalance,doc.totals.openingBalance+doc.totals.income-doc.totals.expense)
})

test('mode API menghasilkan nama file dan lembar cetak bersih tanpa kata mock/simulasi/PostgreSQL', async () => {
  const api = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
    define: { 'import.meta.env.VITE_DATA_SOURCE': '"api"' },
  })
  try {
    const apiDownload = await api.ssrLoadModule('/src/services/adminReportDownloadService.js')
    const { default: ApiSheet } = await api.ssrLoadModule('/src/components/AdminDownloadSheet.jsx')
    const { default: ApiDashboardPage } = await api.ssrLoadModule('/src/pages/AdminDashboardPage.jsx')
    const { default: ApiFinanceReportPage } = await api.ssrLoadModule('/src/pages/AdminFinanceReportPage.jsx')
    const { MemoryRouter, Outlet, Route, Routes } = await import('react-router')
    const { createElement: h } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')

    const report = build()
    const doc = apiDownload.buildAdminDownloadDocument(report, october, ['income', 'monthly'])
    const filename = apiDownload.getAdminDownloadFilename(doc, 'pdf', 1)
    assert.equal(filename, 'laporan-keuangan-income-monthly-2026-10-01--2026-10-31.pdf')
    assert.doesNotMatch(doc.note, /mock|simulasi/i)

    const sheetHtml = renderToStaticMarkup(h(ApiSheet, { document: doc, page: { sectionId: 'income', title: 'Kas Masuk', rows: [], rowOffset: 0, number: 1 }, pageCount: 1 }))
    assert.match(sheetHtml, /admin-download-sheet-header-group/)
    assert.match(sheetHtml, /admin-download-sheet-header-text/)
    assert.match(sheetHtml, /src="\/assets\/masjid-emblem-white\.png"/)
    assert.match(sheetHtml, /<h3>MASJID AL-HIDAYAH SOROLATEN<\/h3>/)
    assert.match(sheetHtml, /LAPORAN KEUANGAN/)
    assert.match(sheetHtml, /Oktober 2026/)
    assert.match(sheetHtml, /KAS MASUK/)
    assert.match(sheetHtml, /Saldo Awal:\s*Rp\s*16\.864\.200/)
    assert.match(sheetHtml, /<th scope="col">No<\/th><th scope="col">Tanggal<\/th><th scope="col">Kategori<\/th><th scope="col">Uraian<\/th><th scope="col">Jumlah<\/th>/)
    assert.doesNotMatch(sheetHtml, /\d+\s+transaksi|admin-download-totals|admin-download-sheet-note|admin-download-cashflow-summary|TOTAL KAS MASUK/)
    assert.match(sheetHtml, /Laporan Keuangan Masjid Al-Hidayah Sorolaten · Nominal dalam Rupiah/)
    assert.match(sheetHtml, /Hal\. 1 \/ 1/)
    assert.match(sheetHtml, /Tidak ada transaksi untuk jenis laporan dan periode ini\./)
    assert.doesNotMatch(sheetHtml, /SIMULASI|MOCK|Data contoh|Bukan laporan resmi|PostgreSQL|APPEND-ONLY/i)

    const incomeRows = doc.sections.find((section) => section.id === 'income').rows
    const incomeMidHtml = renderToStaticMarkup(h(ApiSheet, { document: doc, page: { sectionId: 'income', title: 'Kas Masuk', rows: incomeRows.slice(0, 1), rowOffset: 0, number: 1, sectionPageNumber: 1, sectionPageCount: 2, isSectionFirst: true, isSectionLast: false }, pageCount: 2 }))
    assert.doesNotMatch(incomeMidHtml, /TOTAL KAS MASUK|Lanjutan/)
    assert.match(incomeMidHtml, /class="admin-download-cell-no">1<\/td>/)
    assert.match(incomeMidHtml, /\d{2}\/10\/2026/)
    assert.match(incomeMidHtml, /class="admin-download-category"[^>]*style="[^"]*--category-color:/)

    const incomeLastHtml = renderToStaticMarkup(h(ApiSheet, { document: doc, page: { sectionId: 'income', title: 'Kas Masuk', rows: incomeRows.slice(1), rowOffset: 1, number: 2, sectionPageNumber: 2, sectionPageCount: 2, isSectionFirst: false, isSectionLast: true }, pageCount: 2 }))
    assert.match(incomeLastHtml, /KAS MASUK · Lanjutan/)
    assert.match(incomeLastHtml, /class="admin-download-cell-no">2<\/td>/)
    assert.match(incomeLastHtml, /<tfoot>[\s\S]*colSpan="4"[\s\S]*TOTAL KAS MASUK[\s\S]*1\.791\.500/i)

    const expenseDoc = apiDownload.buildAdminDownloadDocument(report, october, ['expense'])
    const expenseHtml = renderToStaticMarkup(h(ApiSheet, { document: expenseDoc, page: { sectionId: 'expense', title: 'Kas Keluar', rows: expenseDoc.sections[0].rows, rowOffset: 0, number: 1, isSectionLast: true }, pageCount: 1 }))
    assert.match(expenseHtml, /data-section="expense"/)
    assert.match(expenseHtml, /KAS KELUAR/)
    assert.match(expenseHtml, /Saldo Awal:\s*Rp\s*16\.864\.200/)
    assert.match(expenseHtml, /TOTAL KAS KELUAR[\s\S]*1\.427\.500/)
    assert.match(expenseHtml, /class="admin-download-category"[^>]*style="[^"]*--category-color:/)

    const monthlySingleHtml = renderToStaticMarkup(h(ApiSheet, { document: doc, page: { sectionId: 'monthly', title: 'Rekap Bulanan', rows: doc.sections.find((s) => s.id === 'monthly').rows, rowOffset: 0, number: 2, isSectionFirst: true, isSectionLast: true }, pageCount: 2 }))
    assert.match(monthlySingleHtml, /admin-download-kpi-grid/)
    assert.match(monthlySingleHtml, /Total Pemasukan[\s\S]*Total Pengeluaran[\s\S]*Saldo Akhir/)
    assert.match(monthlySingleHtml, /REKAP PER KATEGORI DANA/)
    assert.match(monthlySingleHtml, /Saldo Awal:\s*Rp\s*16\.864\.200/)
    assert.match(monthlySingleHtml, /<th scope="col">No<\/th><th scope="col">Kategori Dana<\/th><th scope="col">Saldo Awal<\/th><th scope="col">Pemasukan<\/th><th scope="col">Pengeluaran<\/th><th scope="col">Saldo Akhir<\/th>/)
    assert.match(monthlySingleHtml, /class="admin-download-cell-no">1<\/td>/)
    assert.match(monthlySingleHtml, /class="admin-download-category"[^>]*style="[^"]*--category-color:/)
    assert.match(monthlySingleHtml, /<th scope="row" colSpan="2" class="admin-download-cell-total-label">TOTAL<\/th>/i)
    assert.doesNotMatch(monthlySingleHtml, /Selisih Arus Kas Periode|admin-download-cashflow-summary/)

    const multiMonthDoc = apiDownload.buildAdminDownloadDocument(report, { startDate: '2026-08-01', endDate: '2026-10-31' }, ['monthly'])
    const multiMonthHtml = renderToStaticMarkup(h(ApiSheet, { document: multiMonthDoc, page: { sectionId: 'monthly', title: 'Rekap Bulanan', rows: multiMonthDoc.sections[0].rows.slice(0, 4), rowOffset: 0, number: 1, sectionPageNumber: 1, sectionPageCount: 2, isSectionFirst: true, isSectionLast: false }, pageCount: 2 }))
    assert.match(multiMonthHtml, /REKAP BULANAN/)
    assert.match(multiMonthHtml, /<th scope="col">Bulan<\/th><th scope="col">Kategori Dana<\/th>/)
    assert.match(multiMonthHtml, /admin-download-kpi-grid/)
    assert.doesNotMatch(multiMonthHtml, /Selisih Arus Kas Periode|admin-download-cashflow-summary/)
    const multiMonthContHtml = renderToStaticMarkup(h(ApiSheet, { document: multiMonthDoc, page: { sectionId: 'monthly', title: 'Rekap Bulanan', rows: multiMonthDoc.sections[0].rows.slice(4), rowOffset: 4, number: 2, sectionPageNumber: 2, sectionPageCount: 2, isSectionFirst: false, isSectionLast: true }, pageCount: 2 }))
    assert.match(multiMonthContHtml, /REKAP BULANAN · Lanjutan/)
    assert.doesNotMatch(multiMonthContHtml, /admin-download-kpi-grid|Selisih Arus Kas Periode|admin-download-cashflow-summary/)

    const categories = mockAdminDashboard.categories.map((category) => ({
      ...category,
      closingBalance: category.openingBalance + category.income - category.expense,
    }))
    const totals = categories.reduce((sum, category) => ({
      openingBalance: sum.openingBalance + category.openingBalance,
      income: sum.income + category.income,
      expense: sum.expense + category.expense,
      closingBalance: sum.closingBalance + category.closingBalance,
    }), { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 })
    const apiDashboard = { ...structuredClone(mockAdminDashboard), categories, totals, apiTransactions: report.transactions, apiTransfers: [], apiCoverage: report.coverage }
    const renderOutlet = (Component) => renderToStaticMarkup(h(
      MemoryRouter,
      { initialEntries: ['/admin/laporan'] },
      h(Routes, null, h(Route, { element: h(Outlet, { context: { dashboard: apiDashboard, error: '', deleteTransaction() {}, reportView: null, setReportView() {} } }) }, h(Route, { path: '*', element: h(Component) })))
    ))

    const dashHtml = renderOutlet(ApiDashboardPage)
    assert.doesNotMatch(dashHtml, /Terakhir Update:/)
    assert.doesNotMatch(dashHtml, /Data contoh|simulasi|mock|PostgreSQL/i)

    const reportHtml = renderOutlet(ApiFinanceReportPage)
    assert.match(reportHtml, /Detail Laporan/)
    assert.match(reportHtml, /Snapshot /)
    assert.doesNotMatch(reportHtml, /Terakhir Update:/)
    assert.doesNotMatch(reportHtml, /mock|simulasi|bukan data resmi|bukan riwayat resmi|PostgreSQL|APPEND-ONLY/i)

    const { default: ApiDownloadPage } = await api.ssrLoadModule('/src/pages/AdminReportDownloadPage.jsx')
    const downloadHtml = renderToStaticMarkup(h(
      MemoryRouter,
      { initialEntries: ['/admin/laporan/unduh'] },
      h(Routes, null, h(Route, { element: h(Outlet, { context: { dashboard: apiDashboard, error: '', reportDownload: null, setReportDownload() {} } }) }, h(Route, { path: '*', element: h(ApiDownloadPage) })))
    ))
    assert.match(downloadHtml, /Kembali ke Laporan/)
    assert.match(downloadHtml, /Kategori Dana[\s\S]*Semua Kategori/)
    assert.match(downloadHtml, /Tata Letak \/ Orientasi[\s\S]*Potret[\s\S]*Lanskap/)
    assert.doesNotMatch(downloadHtml, /aria-label="Breadcrumb"|admin-download-breadcrumb/)

    const filteredDoc = apiDownload.buildAdminDownloadDocument(report, october, ['monthly'], { categoryId: 'mosque' })
    assert.equal(filteredDoc.categoryId, 'mosque')
    assert.equal(filteredDoc.categoryLabel, 'Kas Masjid')
    assert.equal(filteredDoc.categories.length, 1)
    assert.equal(filteredDoc.sections[0].rows.length, 1)
    assert.ok(filteredDoc.transactions.every((item) => item.categoryId === 'mosque'))
    assert.equal(apiDownload.getAdminDownloadFilename(filteredDoc, 'pdf', 1), 'laporan-keuangan-monthly-kas-masjid-2026-10-01--2026-10-31.pdf')
    const filteredSheetHtml = renderToStaticMarkup(h(ApiSheet, { document: filteredDoc, page: { sectionId: 'monthly', title: 'Rekap Bulanan', rows: filteredDoc.sections[0].rows, rowOffset: 0, number: 1 }, pageCount: 1 }))
    assert.match(filteredSheetHtml, /Kategori: Kas Masjid/)
    assert.match(filteredSheetHtml, /<th scope="col">No<\/th><th scope="col">Kategori Dana<\/th><th scope="col">Saldo Awal<\/th><th scope="col">Pemasukan<\/th><th scope="col">Pengeluaran<\/th><th scope="col">Saldo Akhir<\/th>/)
    assert.doesNotMatch(filteredSheetHtml, /seluruh kategori/)

    const landscapeDoc = apiDownload.buildAdminDownloadDocument(report, october, [], { categoryId: 'friday', orientation: 'landscape' })
    assert.deepEqual(landscapeDoc.sections, [])
    assert.equal(apiDownload.getAdminDownloadFilename(landscapeDoc, 'png', 2, { orientation: 'landscape' }), 'laporan-keuangan-lanskap-kotak-jum-at-berkah-2026-10-01--2026-10-31.zip')
    const landscapeReport = buildAdminLandscapeReport(landscapeDoc)
    assert.equal(landscapeReport.status, 'ready')
    assert.equal(landscapeReport.categoryLabel, "Kotak Jum'at Berkah")
    assert.equal(landscapeReport.summary.rows.length, 1)
    assert.throws(() => apiDownload.buildAdminDownloadDocument(report, october, ['monthly'], { categoryId: 'tidak-ada' }), /Kategori dana/)
  } finally {
    await api.close()
  }
})

test('kapasitas potret ramah orang tua memuat September 2026 (14/28/5 + 3 baris 2-line) tepat 3 halaman, menangani singlePageCapacity, dan bebas halaman TOTAL yatim', () => {
  const makeDoc = (incomeCount, expenseCount, monthlyCount) => ({
    sections: [
      { id: 'income', label: 'Kas Masuk', rows: Array.from({ length: incomeCount }, (_, i) => ({ key: `in-${i}` })) },
      { id: 'expense', label: 'Kas Keluar', rows: Array.from({ length: expenseCount }, (_, i) => ({ key: `out-${i}` })) },
      { id: 'monthly', label: 'Rekap Bulanan', rows: Array.from({ length: monthlyCount }, (_, i) => ({ key: `m-${i}` })) },
    ],
  })

  // September 2026 (14 masuk, 28 keluar termasuk 3 baris kategori 2-line ~38px, 5 rekap ~35px) pada ruang tbody ~855px
  const sepDoc = makeDoc(14, 28, 5)
  const sepExpenseHeights = Array.from({ length: 28 }, (_, i) => ([3, 11, 21].includes(i) ? 38.3 : 24.7))
  const sepPages = paginateAdminDownload(sepDoc, {
    income: { capacity: 883, firstPageCapacity: 883, lastPageCapacity: 855, singlePageCapacity: 855, heights: Array(14).fill(24.7) },
    expense: { capacity: 883, firstPageCapacity: 883, lastPageCapacity: 855, singlePageCapacity: 855, heights: sepExpenseHeights },
    monthly: { capacity: 883, firstPageCapacity: 795, lastPageCapacity: 785, singlePageCapacity: 697, heights: Array(5).fill(35) },
  })
  assert.deepEqual(sepPages.map((p) => p.sectionId), ['income', 'expense', 'monthly'])
  assert.ok(sepPages.every((p) => p.isSectionFirst && p.isSectionLast && p.sectionPageCount === 1 && p.rowOffset === 0))

  // Kasus singlePageCapacity Rekap Bulanan: total 720px (<= firstPageCapacity 795, tapi > singlePageCapacity 697) -> terpecah 2 halaman tanpa overflow ringkasan arus kas.
  const monthlySplitDoc = { sections: [{ id: 'monthly', label: 'Rekap Bulanan', rows: Array.from({ length: 20 }, (_, i) => ({ key: `m-${i}` })) }] }
  const monthlySplitPages = paginateAdminDownload(monthlySplitDoc, {
    monthly: { capacity: 883, firstPageCapacity: 795, lastPageCapacity: 785, singlePageCapacity: 697, heights: Array(20).fill(36) },
  })
  assert.deepEqual(monthlySplitPages.map((p) => [p.rows.length, p.rowOffset, p.isSectionFirst, p.isSectionLast]), [
    [19, 0, true, false],
    [1, 19, false, true],
  ])

  // Kasus batas ledger: 35 baris × 25px = 875px (muat di capacity 883, tetapi melebihi lastPageCapacity 855) -> 34 + 1 dengan rowOffset berlanjut.
  const boundaryDoc = { sections: [{ id: 'expense', label: 'Kas Keluar', rows: Array.from({ length: 35 }, (_, i) => ({ key: `e-${i}` })) }] }
  const boundaryPages = paginateAdminDownload(boundaryDoc, { expense: { capacity: 883, lastPageCapacity: 855, heights: Array(35).fill(25) } })
  assert.deepEqual(boundaryPages.map((p) => [p.rows.length, p.rowOffset, p.isSectionLast, p.sectionPageNumber]), [[34, 0, false, 1], [1, 34, true, 2]])

  // validateAdminDownloadSheets menolak tfoot/catatan yang melewati footer serta lembar monthly yang melampaui tinggi A4.
  const singleDoc = { sections: [{ id: 'monthly', label: 'Rekap Bulanan', rows: [{ key: 'r1' }] }] }
  const singlePages = paginateAdminDownload(singleDoc, { monthly: { capacity: 883, singlePageCapacity: 697, heights: [35] } })
  const makeSheet = ({ rowBottom = 100, tfootBottom = null, noteBottom = null, footerTop = 1090, offsetHeight = 480 }) => ({
    dataset: { section: 'monthly' },
    offsetHeight,
    matches: () => true,
    querySelector: (selector) => {
      if (selector === '.admin-download-sheet-footer') return { getBoundingClientRect: () => ({ top: footerTop }) }
      if (selector === 'tfoot' && tfootBottom !== null) return { getBoundingClientRect: () => ({ bottom: tfootBottom }) }
      if (selector === '.admin-download-sheet-note' && noteBottom !== null) return { getBoundingClientRect: () => ({ bottom: noteBottom }) }
      return null
    },
    querySelectorAll: () => [{ dataset: { exportRow: 'r1' }, getBoundingClientRect: () => ({ bottom: rowBottom }) }],
  })
  assert.doesNotThrow(() => validateAdminDownloadSheets(singleDoc, singlePages, [makeSheet({ noteBottom: 1090, offsetHeight: 480 })]))
  assert.throws(() => validateAdminDownloadSheets(singleDoc, singlePages, [makeSheet({ tfootBottom: 1092 })]), /melewati batas/)
  assert.throws(() => validateAdminDownloadSheets(singleDoc, singlePages, [makeSheet({ noteBottom: 1095 })]), /melewati batas/)
  assert.throws(() => validateAdminDownloadSheets(singleDoc, singlePages, [makeSheet({ offsetHeight: 1125 })]), /melewati batas/)

  // resolveAdminPortraitSheetLayout & resolvePdfPageSpec untuk tinggi auto-fit Rekap Bulanan tanpa gepeng.
  assert.deepEqual(resolveAdminPortraitSheetLayout({ dataset: { section: 'income' }, offsetHeight: 500 }), ADMIN_REPORT_PAGE)
  assert.deepEqual(resolveAdminPortraitSheetLayout({ dataset: { section: 'monthly' }, offsetHeight: 486.2 }), { width: 794, height: 487 })
  assert.deepEqual(resolveAdminPortraitSheetLayout({ dataset: { section: 'monthly' }, offsetHeight: 1300 }), { width: 794, height: 1123 })
  assert.deepEqual(resolvePdfPageSpec(ADMIN_REPORT_PAGE, ADMIN_REPORT_PAGE, 'portrait'), { format: 'a4', orientation: 'portrait', widthMm: 210, heightMm: 297 })
  const shortMonthlyPdf = resolvePdfPageSpec({ width: 794, height: 487 }, ADMIN_REPORT_PAGE, 'portrait')
  assert.equal(shortMonthlyPdf.orientation, 'landscape')
  assert.equal(shortMonthlyPdf.widthMm, 210)
  assert.deepEqual(shortMonthlyPdf.format, [210, shortMonthlyPdf.heightMm])
  assert.ok(shortMonthlyPdf.heightMm > 120 && shortMonthlyPdf.heightMm < 140)
  const tallMonthlyPdf = resolvePdfPageSpec({ width: 794, height: 950 }, ADMIN_REPORT_PAGE, 'portrait')
  assert.equal(tallMonthlyPdf.orientation, 'portrait')
})

test('CSS tema potret menjaga kerangka Merah/Biru, warna kategori aktual, Pemasukan hijau di Rekap Bulanan, dan auto-fit tanpa cashflow summary', () => {
  const css = readFileSync(new URL('../src/pages/AdminReportDownloadPage.css', import.meta.url), 'utf8')
  const expenseBlock = css.match(/\.admin-download-sheet\[data-section="expense"\]\s*\{[^}]*\}/)?.[0] || ''
  const monthlyBlock = css.match(/\.admin-download-sheet\[data-section="monthly"\]\s*\{[^}]*\}/)?.[0] || ''
  const emblemBlock = css.match(/\.admin-download-sheet-emblem\s*\{[^}]*\}/)?.[0] || ''
  assert.ok(expenseBlock.length > 0 && monthlyBlock.length > 0 && emblemBlock.length > 0)
  assert.doesNotMatch(emblemBlock, /\bfilter\s*:/)
  assert.doesNotMatch(css, /\.admin-download-cashflow-summary/)
  const forbiddenGreen = /#(006b00|008b43|007e61|007e57|006b3f|005c3c|005c32|005434|edf9ef|eff8f1|e2f6eb|f2fbf6|f3fbf6|e6f7ee|e4f6ec)\b|rgba\(0,\s*(107|126),/i
  assert.doesNotMatch(expenseBlock, forbiddenGreen)
  assert.doesNotMatch(monthlyBlock, forbiddenGreen)
  assert.match(monthlyBlock, /height:\s*auto;/)
  assert.match(css, /\.admin-download-sheet\[data-section="expense"\]\s+td\.admin-download-amount--expense\s*\{\s*color:\s*#c90c45;/)
  assert.match(css, /\.admin-download-sheet\[data-section="monthly"\]\s+td\.admin-download-amount--opening\s*\{\s*color:\s*#475569;/)
  assert.match(css, /\.admin-download-sheet\[data-section="monthly"\]\s+td\.admin-download-amount--income\s*\{\s*color:\s*#007e61;/)
  assert.match(css, /\.admin-download-sheet\[data-section="monthly"\]\s+td\.admin-download-amount--expense\s*\{\s*color:\s*#be123c;/)
  assert.match(css, /\.admin-download-sheet\[data-section="monthly"\]\s+td\.admin-download-amount--closing\s*\{\s*color:\s*#0f294a;/)
  assert.match(css, /\.admin-download-kpi-card--income\s+dd\s*\{\s*color:\s*#007e61;/)
  assert.match(css, /\.admin-download-sheet\s+\.admin-download-category\s*\{[^}]*color:\s*var\(--category-color,\s*#1e293b\);/)
  assert.match(css, /\.admin-download-sheet\s+\.admin-download-category i\s*\{[^}]*background:\s*var\(--category-dot,\s*var\(--sheet-accent\)\);/)
})
