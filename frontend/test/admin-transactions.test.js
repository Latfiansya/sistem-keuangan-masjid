import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { paginateAdminTransactions } from '../src/utils/adminPagination.js'
import { getActiveAdminTransactions, getAdminHistoricalTransactions } from '../src/services/adminTransactionData.js'
import { buildAdminFinanceReport, buildAdminMonthlyRecap, summarizeAdminFinanceTransactions } from '../src/services/adminFinanceReportService.js'

let server, getAdminDashboard, service, Page
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', define: { 'import.meta.env.VITE_DATA_SOURCE': '"mock"' } })
  ;({ getAdminDashboard } = await server.ssrLoadModule('/src/services/adminDashboardService.js'))
  service = await server.ssrLoadModule('/src/services/adminTransactionService.js')
  ;({ default: Page } = await server.ssrLoadModule('/src/pages/AdminTransactionPage.jsx'))
})
after(async () => { await server?.close() })
const values = { date: '2026-11-11', categoryId: 'mosque', description: 'Transaksi uji sesi', amount: '250000', personName: 'Nama Contoh', notes: 'Catatan\nopsional', showDonorNamePublic: true }

test('pagination 20/30/50/Semua mengikuti hasil filter, halaman kosong dan nomor di luar rentang', () => {
  const rows = Array.from({ length: 141 }, (_, id) => ({ id }))
  for (const size of [20, 30, 50]) {
    const first = paginateAdminTransactions(rows, 1, size)
    assert.equal(first.rows.length, size)
    assert.equal(first.start, 1)
    assert.equal(first.end, size)
    const last = paginateAdminTransactions(rows, 999, size)
    assert.equal(last.page, Math.ceil(141 / size))
    assert.equal(last.end, 141)
    assert.equal(last.rows.at(-1).id, 140)
    assert.equal(paginateAdminTransactions(rows, -1, size).page, 1)
  }
  assert.deepEqual(paginateAdminTransactions(rows, 99, 'all').rows, rows)
  assert.deepEqual(paginateAdminTransactions(rows, 99, 'all').pages, [])
  assert.deepEqual(paginateAdminTransactions([], 9).rows, [])
  assert.equal(paginateAdminTransactions([], 9).start, 0)
  assert.equal(paginateAdminTransactions([], 9).end, 0)
  const filtered = rows.filter((row) => row.id % 2 === 0)
  assert.deepEqual(paginateAdminTransactions(filtered, 2).rows, filtered.slice(20, 40))
})

test('nomor awal/tengah/akhir tanpa duplikat dan ellipsis hanya pada celah', () => {
  const rows = Array.from({ length: 201 }, (_, id) => ({ id }))
  assert.deepEqual(paginateAdminTransactions(rows, 1).pages, [1, 2, 3, '…', 11])
  assert.deepEqual(paginateAdminTransactions(rows, 6).pages, [1, '…', 5, 6, 7, '…', 11])
  assert.deepEqual(paginateAdminTransactions(rows, 11).pages, [1, '…', 9, 10, 11])
  assert.deepEqual(paginateAdminTransactions(rows.slice(0, 108)).pages, [1, 2, 3, 4, 5, 6])
  for (let page = 1; page <= 11; page++) {
    const pages = paginateAdminTransactions(rows, page).pages.filter(Number.isInteger)
    assert.equal(new Set(pages).size, pages.length)
    assert.ok(pages.every((number) => number >= 1 && number <= 11))
    assert.ok(pages.includes(page))
  }
})

test('edit dan hapus historis berupa lapisan sesi, ID stabil dan relasi kategori/nominal konsisten tanpa mengubah fixture/snapshot', async () => {
  const original = await getAdminDashboard()
  const before = structuredClone(original)
  const baseline = getAdminHistoricalTransactions(original)
  const first = service.editMockAdminTransaction(original, 'admin-trx-01', { ...values, amount: '217000', categoryId: 'friday' })
  const edited = getActiveAdminTransactions(first).find((row) => row.id === 'admin-trx-01')
  assert.equal(edited.type, 'income')
  assert.equal(edited.categoryId, 'friday')
  assert.equal(edited.amount, 217000)
  assert.equal(edited.sessionEdited, true)
  assert.equal(edited.showDonorNamePublic, true)
  assert.deepEqual(getAdminHistoricalTransactions(first), baseline)
  assert.deepEqual(original, before)
  assert.equal(service.getAdminRecentTransactions(first).find((row) => row.id === edited.id).amount, 217000)
  const report = buildAdminFinanceReport(first)
  assert.equal(report.transactions.length, 249)
  assert.equal(buildAdminMonthlyRecap(report).at(-1).totals.closingBalance, 17228200 + 100000)
  assert.deepEqual(report.totals, before.totals)
  const deleted = service.deleteMockAdminTransaction(first, edited.id)
  assert.equal(getActiveAdminTransactions(deleted).length, 248)
  assert.ok(!service.getAdminRecentTransactions(deleted).some((row) => row.id === edited.id))
  assert.equal(buildAdminMonthlyRecap(buildAdminFinanceReport(deleted)).at(-1).totals.closingBalance, 17228200 - 117000)
  assert.deepEqual(getAdminHistoricalTransactions(deleted), baseline)
  assert.deepEqual(deleted.totals, before.totals)
  assert.equal(getActiveAdminTransactions(await getAdminDashboard()).length, 249)
})

test('tambahan sesi, edit berulang, privasi pengeluaran dan hapus memakai satu data aktif di semua pembaca', async () => {
  const original = await getAdminDashboard()
  const added = service.addMockAdminTransaction(original, values, 'expense')
  const id = added.sessionTransactions[0].id
  const edited = service.editMockAdminTransaction(added, id, { ...values, amount: '75000' })
  const again = service.editMockAdminTransaction(edited, id, { ...values, amount: '50000' })
  assert.equal(getActiveAdminTransactions(again).find((row) => row.id === id).showDonorNamePublic, false)
  const report = buildAdminFinanceReport(again)
  assert.equal(report.transactions.length, 250)
  assert.equal(report.historicalTransactionCount, 249)
  assert.equal(buildAdminMonthlyRecap(report).at(-1).totals.closingBalance, 17228200 - 50000)
  const summary = summarizeAdminFinanceTransactions(report.transactions)
  const baseline = summarizeAdminFinanceTransactions(getAdminHistoricalTransactions(original))
  assert.equal(summary.expense, baseline.expense + 50000)
  const removed = service.deleteMockAdminTransaction(again, id)
  assert.deepEqual(getActiveAdminTransactions(removed), getActiveAdminTransactions(original))
  assert.equal(service.getAdminRecentTransactions(removed).length, 5)
  assert.deepEqual(removed.totals, original.totals)
})

test('validasi edit berbagi aturan tambah; ID hilang, kategori tak dikenal dan nominal tidak valid ditolak', async () => {
  const source = await getAdminDashboard()
  for (const overrides of [{ amount: '0' }, { amount: '1.5' }, { date: '2026-02-31' }, { categoryId: 'unknown' }, { description: ' ' }]) assert.throws(() => service.editMockAdminTransaction(source, 'admin-trx-01', { ...values, ...overrides }))
  assert.throws(() => service.editMockAdminTransaction(source, 'unknown', values), /tidak ditemukan/)
  assert.throws(() => service.deleteMockAdminTransaction(source, 'unknown'), /tidak ditemukan/)
  const removed = service.deleteMockAdminTransaction(source, 'admin-trx-01')
  assert.throws(() => service.deleteMockAdminTransaction(removed, 'admin-trx-01'), /tidak ditemukan/)
})

test('detail/edit URL langsung merender transaksi sebenarnya; pengeluaran tanpa kontrol privasi dan ID hilang memiliki jalan kembali', async () => {
  const dashboard = await getAdminDashboard()
  function render(id, edit = false) {
    const child = h(Route, { path: '/admin/laporan/transaksi/:id' + (edit ? '/edit' : ''), element: h(Page, { edit }) })
    const routes = h(Routes, null, h(Route, { element: h(Outlet, { context: { dashboard, error: '', setReportView: () => {} } }) }, child))
    return renderToStaticMarkup(h(MemoryRouter, { initialEntries: [`/admin/laporan/transaksi/${id}${edit ? '/edit' : ''}`] }, routes))
  }

  const detailHtml = render('admin-trx-01')
  assert.match(detailHtml, /Infaq Pengajian Malam Kamis/)
  assert.match(detailHtml, />Duplikat<\/button>/)
  assert.match(detailHtml, /Kembali ke Kas Masuk/)
  assert.match(detailHtml, /admin-transaction-meta-category/)
  assert.doesNotMatch(detailHtml, /admin-type-badge|aria-label="Breadcrumb"|admin-transaction-breadcrumb/)
  assert.match(render('admin-trx-02'), /Snack Pengajian Malam Kamis/)
  assert.doesNotMatch(render('admin-trx-02'), /admin-type-badge/)
  const editHtml = render('admin-trx-01', true)
  assert.match(editHtml, /value="117.000"/)
  assert.match(editHtml, /role="radiogroup"[^>]*aria-labelledby="admin-transaction-categoryId-label"/)
  assert.doesNotMatch(editHtml, /admin-type-badge|>Duplikat<\/button>|<select\b|type="date"|aria-label="Breadcrumb"/)
  assert.doesNotMatch(render('admin-trx-01', true), /Tampilkan nama pemberi infaq|Nama Pemberi Infaq/)
  assert.doesNotMatch(render('admin-trx-02', true), /Tampilkan nama pemberi infaq|Nama Penerima/)
  assert.match(render('unknown'), /Transaksi tidak ditemukan.*Kembali ke Laporan/)
})

test('Quick Input padat: radio button ringkas kategori, combobox saran uraian tanpa datalist, toggle keterangan opsional, dan Simpan & Tambah Lagi', async () => {
  const { default: AdminTransactionFields } = await server.ssrLoadModule('/src/components/AdminTransactionFields.jsx')
  const { default: AdminTransactionForm } = await server.ssrLoadModule('/src/components/AdminTransactionForm.jsx')
  const categories = [
    { id: 'mosque', label: 'Kas Masjid', color: 'green' },
    { id: 'friday', label: "Kotak Jum'at Berkah", color: 'amber' },
    { id: 'custom-cat', label: 'Dana Sosial Baru', color: 'blue' },
  ]

  // Saat notes kosong, Keterangan terlipat menjadi tombol + Tambah keterangan (opsional).
  const fieldsCollapsed = renderToStaticMarkup(h(AdminTransactionFields, {
    values: { ...values, categoryId: 'mosque', notes: '' },
    errors: {},
    categories,
    type: 'income',
    change: () => {},
    quickDescriptions: [
      { label: 'Infaq Jumat', count: 5, latestDate: '2026-10-18' },
      { label: 'Infaq Pengajian', count: 3, latestDate: '2026-10-15' },
    ],
  }))
  assert.match(fieldsCollapsed, /role="radiogroup"/)
  assert.match(fieldsCollapsed, /admin-transaction-category-radios/)
  assert.match(fieldsCollapsed, /type="radio"[^>]*name="categoryId"[^>]*value="custom-cat"/)
  assert.match(fieldsCollapsed, /Dana Sosial Baru/)
  assert.match(fieldsCollapsed, /role="combobox"[^>]*aria-autocomplete="list"/)
  assert.match(fieldsCollapsed, /aria-label="Tampilkan saran uraian"/)
  assert.match(fieldsCollapsed, /Tambah keterangan \(opsional\)/)
  assert.doesNotMatch(fieldsCollapsed, /Uraian cepat:|<datalist\b|<select\b|type="date"|id="admin-transaction-notes"/)

  // Saat tidak ada preset, tombol chevron saran uraian tidak dirender.
  const fieldsWithoutPresets = renderToStaticMarkup(h(AdminTransactionFields, {
    values: { ...values, categoryId: 'custom-cat', notes: '' },
    errors: {},
    categories,
    type: 'income',
    change: () => {},
    quickDescriptions: [],
  }))
  assert.doesNotMatch(fieldsWithoutPresets, /aria-label="Tampilkan saran uraian"|role="combobox"/)

  // Pada mode Duplikat dengan catatan terisi, Keterangan otomatis terbuka dan tidak ada catatan panjang database.
  const modalHtml = renderToStaticMarkup(h(AdminTransactionForm, {
    type: 'income',
    categories,
    transactions: [
      { id: 't1', type: 'income', categoryId: 'mosque', date: '2026-10-15', description: 'Infaq Jumat' },
    ],
    initialValues: {
      date: '2026-11-11',
      categoryId: 'mosque',
      description: 'Infaq Jumat',
      amount: '150000',
      notes: 'Catatan duplikat',
    },
    isDuplicate: true,
    onSave: () => {},
    onClose: () => {},
    returnFocusRef: { current: null },
  }))
  assert.match(modalHtml, /<footer><button type="button" class="admin-transaction-cancel">Batal<\/button><button type="submit" class="admin-transaction-save">Simpan<\/button><\/footer>/)
  assert.doesNotMatch(modalHtml, /Simpan &amp; Tambah Lagi|Simpan \+ Lagi|admin-transaction-save-continue|admin-transaction-batch-feedback/)
  assert.match(modalHtml, /Duplikat pemasukan/)
  assert.match(modalHtml, /value="150\.000"/)
  assert.match(modalHtml, /id="admin-transaction-notes"[^>]*>Catatan duplikat/)
  assert.match(modalHtml, /aria-label="Tampilkan saran uraian"/)
  assert.doesNotMatch(modalHtml, /langsung disimpan ke database|<datalist\b|<select\b|type="date"/)
})

test('opsi Buat kwitansi menampilkan input pihak kwitansi & metode, sedangkan Keterangan disembunyikan sementara di mode API', async () => {
  const { default: AdminTransactionFields } = await server.ssrLoadModule('/src/components/AdminTransactionFields.jsx')
  const categories = [{ id: 'mosque', label: 'Kas Masjid' }]

  const incomeFields = renderToStaticMarkup(h(AdminTransactionFields, {
    values: { ...values, createReceipt: true, receiptPaymentMethod: 'Transfer Bank' },
    errors: {},
    categories,
    type: 'income',
    change: () => {},
    allowCreateReceipt: true,
  }))
  assert.match(incomeFields, /Buat kwitansi/)
  assert.match(incomeFields, /Telah terima dari/)
  assert.match(incomeFields, /Metode Pembayaran/)
  assert.match(incomeFields, /Hamba Allah/)
  assert.doesNotMatch(incomeFields, /Tampilkan nama pemberi infaq/)

  const expenseFields = renderToStaticMarkup(h(AdminTransactionFields, {
    values: { ...values, createReceipt: true, receiptPaymentMethod: 'QRIS' },
    errors: {},
    categories,
    type: 'expense',
    change: () => {},
    allowCreateReceipt: true,
  }))
  assert.match(expenseFields, /Buat kwitansi/)
  assert.match(expenseFields, /Telah diserahkan kepada/)
  assert.match(expenseFields, /Metode Pembayaran/)
  assert.match(expenseFields, /Penerima/)

  const editIncomeFields = renderToStaticMarkup(h(AdminTransactionFields, {
    values: { ...values, createReceipt: false },
    errors: {},
    categories,
    type: 'income',
    change: () => {},
  }))
  assert.doesNotMatch(editIncomeFields, /Buat kwitansi|Telah terima dari|Tampilkan nama pemberi infaq/)

  const apiServer = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
    define: { 'import.meta.env.VITE_DATA_SOURCE': '"api"' },
  })
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    const parsed = JSON.parse(init.body)
    calls.push({ url, body: parsed })
    return new Response(JSON.stringify({ success: true, data: { id: '77', type: parsed.type, receipt: { id: '88', number: '4', type: parsed.type === 'expense' ? 'pengeluaran' : 'pemasukan' } } }), { status: 201 })
  }
  try {
    const { default: ApiTransactionFields } = await apiServer.ssrLoadModule('/src/components/AdminTransactionFields.jsx')
    const apiFieldsHtml = renderToStaticMarkup(h(ApiTransactionFields, {
      values: { ...values, createReceipt: false },
      errors: {},
      categories,
      type: 'income',
      change: () => {},
      allowCreateReceipt: true,
    }))
    assert.match(apiFieldsHtml, /admin-transaction-notes/)
    assert.doesNotMatch(apiFieldsHtml, /Tampilkan nama pemberi infaq/)

    const apiService = await apiServer.ssrLoadModule('/src/services/adminTransactionService.js')
    const createdIncome = await apiService.createApiAdminTransaction({ ...values, createReceipt: true, receiptPaymentMethod: 'Transfer Bank' }, 'income')
    assert.equal(createdIncome.receipt.number, '4')
    assert.equal(calls[0].body.createReceipt, true)
    assert.equal(calls[0].body.receiptPaymentMethod, 'Transfer')
    assert.equal(calls[0].body.personName, 'Nama Contoh')

    const createdExpense = await apiService.createApiAdminTransaction({ ...values, createReceipt: true, receiptPaymentMethod: 'QRIS' }, 'expense')
    assert.equal(createdExpense.receipt.type, 'pengeluaran')
    assert.equal(calls[1].body.createReceipt, true)
    assert.equal(calls[1].body.receiptPaymentMethod, 'QRIS')
  } finally {
    globalThis.fetch = originalFetch
    await apiServer.close()
  }
})
