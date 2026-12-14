import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'

const root = fileURLToPath(new URL('../', import.meta.url))
let server
let infaqService
let InfaqConfirmationPage
let ContactPage
let App
let getVisibleAdminNavigation
let getPublicContent

before(async () => {
  server = await createServer({
    root,
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
    define: { 'import.meta.env.VITE_DATA_SOURCE': '"mock"' },
  })
  infaqService = await server.ssrLoadModule('/src/services/infaqConfirmationService.js')
  ;({ default: InfaqConfirmationPage } = await server.ssrLoadModule('/src/pages/InfaqConfirmationPage.jsx'))
  ;({ default: ContactPage } = await server.ssrLoadModule('/src/pages/ContactPage.jsx'))
  ;({ default: App } = await server.ssrLoadModule('/src/App.jsx'))
  ;({ getVisibleAdminNavigation } = await server.ssrLoadModule('/src/utils/adminNavigation.js'))
  ;({ getPublicContent } = await server.ssrLoadModule('/src/services/publicContentService.js'))
})

after(async () => {
  await server?.close()
})

function renderPublicRoute(path, Component, context) {
  const page = h(Route, { path, element: h(Component) })
  const layout = h(Route, { element: h(Outlet, { context }) }, page)
  return renderToStaticMarkup(h(MemoryRouter, { initialEntries: [`/${path}`] }, h(Routes, null, layout)))
}

test('normalisasi WhatsApp dan validasi formulir Konfirmasi Infaq publik bekerja akurat', async () => {
  assert.equal(infaqService.normalizeWhatsappInput('0812-5215-5394'), '6281252155394')
  assert.equal(infaqService.normalizeWhatsappInput('+62 857 1111 2222'), '6285711112222')
  assert.equal(infaqService.normalizeWhatsappInput('0812'), null)

  const invalid = infaqService.validatePublicInfaqForm({
    donorName: '',
    isAnonymous: false,
    whatsappNumber: 'abc',
    amount: '0',
    paymentMethod: 'Lainnya',
    note: 'x'.repeat(301),
  })
  assert.ok(invalid.donorName)
  assert.ok(invalid.whatsappNumber)
  assert.ok(invalid.amount)
  assert.ok(invalid.paymentMethod)
  assert.ok(invalid.note)

  // Anonim tidak membutuhkan donorName manual
  const validAnon = infaqService.validatePublicInfaqForm({
    donorName: '',
    isAnonymous: true,
    whatsappNumber: '081252155394',
    amount: '150000',
    paymentMethod: 'QRIS',
    note: 'Infaq Jumat',
  })
  assert.deepEqual(validAnon, {})

  // Mode mock mengembalikan respons simulasi valid dengan URL WhatsApp
  const mockResult = await infaqService.submitPublicInfaqConfirmation({
    donorName: '',
    isAnonymous: true,
    whatsappNumber: '081252155394',
    amount: '150000',
    paymentMethod: 'QRIS',
    note: 'Untuk kas masjid',
  })
  assert.match(mockResult.kodeReferensi, /^INF-\d{8}-01$/)
  assert.equal(mockResult.donorName, 'Hamba Allah')
  assert.match(mockResult.whatsappUrl, /^https:\/\/wa\.me\/6281234567890\?text=/)
})

test('halaman /konfirmasi-infaq tampil lengkap tanpa kontrol native dan menangani status nonaktif', async () => {
  const content = await getPublicContent()
  content.contact.donation = {
    ...content.contact.donation,
    whatsappEnabled: true,
    contactWhatsapp: '6281252155394',
  }

  const activeHtml = renderPublicRoute('konfirmasi-infaq', InfaqConfirmationPage, { content, error: '' })
  assert.match(activeHtml, /Konfirmasi <em>Infaq<\/em>/)
  assert.match(activeHtml, /Tampilkan sebagai <strong>Hamba Allah<\/strong>/)
  assert.match(activeHtml, /Metode Pembayaran/)
  assert.match(activeHtml, /Kirim Konfirmasi &amp; Buka WhatsApp/)
  assert.doesNotMatch(activeHtml, /<select\b|type="date"|type="time"|type="month"/i)

  const disabledContent = structuredClone(content)
  disabledContent.contact.donation.whatsappEnabled = false
  const disabledHtml = renderPublicRoute('konfirmasi-infaq', InfaqConfirmationPage, { content: disabledContent, error: '' })
  assert.match(disabledHtml, /Layanan konfirmasi infaq sedang tidak aktif/)
})

test('DonationSection di /kontak menghormati toggle QRIS/Bank/WhatsApp, catatan infaq, dan menampilkan CTA /konfirmasi-infaq', async () => {
  const content = await getPublicContent()
  content.contact.donation = {
    qris: { verified: true, imageSrc: '/api/public/files/qris/abc' },
    qrisEnabled: true,
    bankEnabled: false,
    banks: [],
    bank: { verified: false, name: null, number: null, recipient: null },
    bank2: { verified: false, name: null, number: null, recipient: null },
    whatsappEnabled: true,
    contactWhatsapp: '6281252155394',
    donationNote: 'Catatan resmi D-21 dari database.',
  }

  const html = renderPublicRoute('kontak', ContactPage, { content, error: '' })
  assert.match(html, /Pindai QRIS/)
  assert.doesNotMatch(html, /Transfer Bank/)
  assert.match(html, /contact-donation-grid--single/)
  assert.match(html, /Catatan resmi D-21 dari database\./)
  assert.match(html, /href="\/konfirmasi-infaq"/)
  assert.match(html, /Konfirmasi Infaq/)
})

test('menu dan halaman /admin/konfirmasi-infaq tersedia untuk Admin dan Super Admin tanpa kontrol native', async () => {
  const adminFinanceMenus = getVisibleAdminNavigation('Admin', 'api')
    .find((group) => group.label === 'Keuangan')
    ?.items.map((item) => item.to) ?? []
  const superAdminFinanceMenus = getVisibleAdminNavigation('Super Admin', 'api')
    .find((group) => group.label === 'Keuangan')
    ?.items.map((item) => item.to) ?? []
  assert.ok(adminFinanceMenus.includes('/admin/konfirmasi-infaq'))
  assert.ok(superAdminFinanceMenus.includes('/admin/konfirmasi-infaq'))

  const html = renderToStaticMarkup(h(MemoryRouter, { initialEntries: ['/admin/konfirmasi-infaq'] }, h(App)))
  assert.match(html, /<h1>Konfirmasi Infaq<\/h1>/)
  assert.match(html, /Menunggu Verifikasi/)
  assert.match(html, /Terverifikasi/)
  assert.match(html, /Belum Terverifikasi/)
  assert.doesNotMatch(html, /PostgreSQL|<select\b|type="date"|type="time"|type="month"/i)

  const { buildFallbackReceiptFromInfaqItem } = await server.ssrLoadModule('/src/utils/adminReceipt.js')
  const built = buildFallbackReceiptFromInfaqItem({
    receiptId: '55',
    receiptNumber: '012',
    donorName: 'Ahmad',
    isAnonymous: false,
    claimedAmount: 100000,
    verifiedAmount: 150000,
    paymentMethod: 'QRIS',
    verifiedAt: '2026-11-20T14:30:00',
    transactionId: '90',
    categoryId: 'mosque',
    categoryLabel: 'Kas Masjid',
  })
  assert.deepEqual(built, {
    id: '55',
    number: '012',
    type: 'pemasukan',
    payer: 'Ahmad',
    purpose: 'Infaq dari Ahmad',
    method: 'QRIS',
    amount: '150000',
    date: '20/11/2026',
    transactionId: '90',
    categoryId: 'mosque',
    categoryLabel: 'Kas Masjid',
    status: 'Aktif',
    cancelledAt: null,
  })
  const anonBuilt = buildFallbackReceiptFromInfaqItem({
    receiptId: '56',
    receiptNumber: '013',
    donorName: 'Budi',
    isAnonymous: true,
    claimedAmount: 50000,
    verifiedAmount: null,
    paymentMethod: 'Transfer Bank',
    createdDateWib: '2026-11-19',
  })
  assert.equal(anonBuilt.payer, 'Hamba Allah')
  assert.equal(anonBuilt.purpose, 'Infaq dari Hamba Allah')
  assert.equal(anonBuilt.date, '19/11/2026')
  assert.equal(buildFallbackReceiptFromInfaqItem({ id: '1' }), null)

  // Guard popover [⋯] kartu Terverifikasi: dirender bila ada aksi sekunder, dan tidak dirender bila 0 aksi sekunder.
  const { VerifiedOverflowMenu } = await server.ssrLoadModule('/src/pages/AdminInfaqConfirmationPage.jsx')
  const withActionsHtml = renderToStaticMarkup(h(MemoryRouter, null, h(VerifiedOverflowMenu, {
    item: { id: '1', kodeReferensi: 'INF-20261120-01', receiptId: '55', transactionId: '90' },
    supportsShare: true,
    exportingKey: '',
    onShare: () => {},
  })))
  assert.match(withActionsHtml, /admin-infaq-overflow-trigger/)
  assert.match(withActionsHtml, /aria-haspopup="menu"/)
  assert.match(withActionsHtml, /Aksi lainnya untuk INF-20261120-01/)

  const emptyActionsHtml = renderToStaticMarkup(h(MemoryRouter, null, h(VerifiedOverflowMenu, {
    item: { id: '2', kodeReferensi: 'INF-20261120-02', receiptId: null, transactionId: null },
    supportsShare: false,
    exportingKey: '',
    onShare: () => {},
  })))
  assert.equal(emptyActionsHtml, '')
})
