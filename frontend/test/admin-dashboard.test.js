import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'

const root = fileURLToPath(new URL('../', import.meta.url))
const createTestServer = (mode) => createServer({
  root, server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom',
  define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify(mode) },
})
let server
let getAdminDashboard
let Page
let App
before(async () => {
  server = await createTestServer('mock')
  ;({ getAdminDashboard } = await server.ssrLoadModule('/src/services/adminDashboardService.js'))
  ;({ default: Page } = await server.ssrLoadModule('/src/pages/AdminDashboardPage.jsx'))
  ;({ default: App } = await server.ssrLoadModule('/src/App.jsx'))
})
after(async () => { await server?.close() })

const renderPage = (context) => renderToStaticMarkup(h(MemoryRouter, null, h(Routes, null,
  h(Route, { element: h(Outlet, { context }) }, h(Route, { index: true, element: h(Page) })),
)))

test('saldo dashboard sesuai referensi, tiap kategori dan total konsisten dalam integer Rupiah', async () => {
  const { categories, totals } = await getAdminDashboard()
  assert.deepEqual(totals, { openingBalance: 16864200, income: 1791500, expense: 1427500, closingBalance: 17228200 })
  assert.deepEqual(categories.map((row) => row.closingBalance), [12718200, 3654000, 856000])
  for (const row of [...categories, totals]) {
    for (const key of ['openingBalance', 'income', 'expense', 'closingBalance']) assert.ok(Number.isSafeInteger(row[key]))
    assert.equal(row.openingBalance + row.income - row.expense, row.closingBalance)
  }
})

test('lima transaksi terbaru valid dan hanya cuplikan dari mutasi kategori', async () => {
  const data = await getAdminDashboard()
  assert.equal(data.recentTransactions.length, 5)
  assert.equal(new Set(data.recentTransactions.map((item) => item.id)).size, 5)
  assert.equal(data.updatedDate, '2026-10-20')
  for (const [index, item] of data.recentTransactions.entries()) {
    assert.ok(data.categories.some((category) => category.id === item.categoryId))
    assert.ok(Number.isSafeInteger(item.amount) && item.amount > 0)
    assert.ok(['income', 'expense'].includes(item.type))
    assert.ok(item.date <= data.updatedDate)
    if (index) assert.ok(item.date <= data.recentTransactions[index - 1].date)
  }
  for (const category of data.categories) {
    for (const [type, key] of [['income', 'income'], ['expense', 'expense']]) {
      const sum = data.recentTransactions.filter((item) => item.categoryId === category.id && item.type === type).reduce((total, item) => total + item.amount, 0)
      assert.ok(sum <= category[key])
    }
  }
})

test('mock admin terisolasi dari mutasi dan mendukung pembatalan', async () => {
  const data = await getAdminDashboard()
  data.categories[0].openingBalance = 1
  data.recentTransactions.pop()
  data.account.name = 'Diubah'
  const fresh = await getAdminDashboard()
  assert.equal(fresh.categories[0].openingBalance, 13463200)
  assert.equal(fresh.recentTransactions.length, 5)
  assert.equal(fresh.account.name, 'Super Admin')
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(getAdminDashboard({ signal: controller.signal }), { name: 'AbortError' })
})

test('mode API mengambil ringkasan dashboard dari /api/admin/dashboard tanpa fallback mock', async () => {
  const api = await createTestServer('api')
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({
      success: true,
      data: { updatedDate: '2026-10-31', account: { name: 'Admin DB', email: 'a@b.id', initials: 'AD' }, categories: [], totals: { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 }, recentTransactions: [] },
    }), { status: 200 })
  }
  try {
    const service = await api.ssrLoadModule('/src/services/adminDashboardService.js')
    const data = await service.getAdminDashboard()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, '/api/admin/dashboard')
    assert.equal(calls[0].init.credentials, 'include')
    assert.equal(data.account.name, 'Admin DB')
  } finally { globalThis.fetch = originalFetch; await api.close() }
})

test('dashboard menangani loading/error dan menampilkan tabel dan tujuh tombol navigasi aktif dari satu data', async () => {
  assert.match(renderPage({ dashboard: null, error: '' }), /role="status".*Memuat dashboard/)
  assert.match(renderPage({ dashboard: null, error: 'Gagal memuat.' }), /role="alert".*Gagal memuat/)
  const html = renderPage({ dashboard: await getAdminDashboard(), error: '' })
  assert.equal((html.match(/<table\b/g) || []).length, 2)
  assert.equal((html.match(/<button\b/g) || []).length - (html.match(/disabled=""/g) || []).length, 7)
  assert.equal(html.includes('disabled=""'), false)
  assert.match(html, /title="Lihat semua transaksi di laporan"[^>]*>Lihat Semua/)
  assert.doesNotMatch(html, /Daftar transaksi lengkap belum tersedia/)
  assert.match(html, /Data contoh/)
  assert.match(html, /Saldo Awal \(Rp\)/)
  assert.match(html, /17\.228\.200/)
  assert.doesNotMatch(html, /realtime|<a\b|type="password"/)
})

test('route dashboard langsung memakai layout admin tanpa gate atau layout publik', () => {
  for (const route of ['/admin/dashboard', '/admin/dashboard/']) {
    const html = renderToStaticMarkup(h(MemoryRouter, { initialEntries: [route] }, h(App)))
    assert.equal((html.match(/<h1\b/g) || []).length, 1)
    assert.equal((html.match(/<main\b/g) || []).length, 1)
    assert.match(html, /admin-shell/)
    assert.match(html, /aria-current="page"[^>]*href="\/admin\/dashboard"/)
    assert.match(html, /Memuat dashboard keuangan/)
    assert.doesNotMatch(html, /public-layout|public-footer|admin-login-form|report-access-panel/)
  }
})

test('bottom navigation mobile admin memiliki 5 rute langsung termasuk Infaq dan Kwitansi serta ikon Transaksi yang seimbang', async () => {
  const { adminMobileBottomNav } = await server.ssrLoadModule('/src/utils/adminNavigation.js')
  assert.deepEqual(
    adminMobileBottomNav.map((item) => [item.label, item.ariaLabel || null, item.to, item.badgeKey || null, item.strokeWidth]),
    [
      ['Dashboard', null, '/admin/dashboard', null, 1.9],
      ['Transaksi', 'Kelola Transaksi', '/admin/kelola-dana', null, 2.2],
      ['Laporan', null, '/admin/laporan', null, 1.9],
      ['Infaq', null, '/admin/konfirmasi-infaq', 'pendingInfaqCount', 1.9],
      ['Kwitansi', null, '/admin/kwitansi', null, 1.9],
    ]
  )

  const html = renderToStaticMarkup(h(MemoryRouter, { initialEntries: ['/admin/kwitansi'] }, h(App)))
  assert.match(html, /class="admin-bottom-nav" aria-label="Navigasi cepat admin"/)
  assert.equal((html.match(/class="admin-bottom-nav-item/g) || []).length, 5)
  assert.match(html, /aria-current="page"[^>]*class="admin-bottom-nav-item active"[^>]*href="\/admin\/kwitansi"/)
  assert.doesNotMatch(html, /admin-bottom-nav[\s\S]*Lainnya/)
  assert.match(html, /aria-label="Kelola Transaksi"[^>]*href="\/admin\/kelola-dana"|href="\/admin\/kelola-dana"[^>]*aria-label="Kelola Transaksi"/)
})

test('tabel Resume Saldo dan Transaksi Terbaru menyertakan atribut mobile compact list tanpa mengubah konten desktop', async () => {
  const html = renderPage({ dashboard: await getAdminDashboard(), error: '' })
  assert.match(html, /data-label="Awal"/)
  assert.match(html, /data-label="Masuk"/)
  assert.match(html, /data-label="Keluar"/)
  assert.match(html, /data-short-date="15 Okt 2026"/)
  assert.match(html, /class="admin-recent-amount"/)
})
