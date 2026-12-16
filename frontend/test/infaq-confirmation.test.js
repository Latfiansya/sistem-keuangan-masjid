import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
let InfaqConfirmationSuccess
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
  ;({ default: InfaqConfirmationPage, InfaqConfirmationSuccess } = await server.ssrLoadModule('/src/pages/InfaqConfirmationPage.jsx'))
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

test('InfaqConfirmationSuccess merender ringkasan 2 kolom terurut, preview collapsible, dan CSS mobile bebas bug melar 240px', () => {
  const html = renderToStaticMarkup(h(MemoryRouter, null, h(InfaqConfirmationSuccess, {
    result: {
      kodeReferensi: 'INF-20261216-01',
      donorName: 'Ahmad Fauzi',
      whatsappNumber: '6281234567890',
      claimedAmount: 250000,
      paymentMethod: 'QRIS',
      dateDisplay: '16 Desember 2026',
      note: 'Untuk kas masjid',
      whatsappMessage: 'Assalamu’alaikum Takmir Masjid Al-Hidayah\nKode: INF-20261216-01',
      whatsappUrl: 'https://wa.me/6281234567890?text=test',
    },
    copied: false,
    onCopy: () => {},
    onReset: () => {},
  })))

  assert.match(html, /KONFIRMASI TERCATAT/)
  assert.match(html, /Terima kasih atas infaq Anda/)
  assert.match(html, /INF-20261216-01/)
  assert.match(html, /Rp 250\.000/)
  assert.match(html, /<a class="infaq-confirm-primary-btn"[^>]*>.*Buka WhatsApp Pengurus/)
  assert.match(html, /Salin Pesan/)
  assert.match(html, /<details class="infaq-confirm-preview">/)
  assert.match(html, /Isi Pesan WhatsApp[\s\S]*Lihat/)
  assert.match(html, /<pre>Assalamu’alaikum Takmir Masjid Al-Hidayah/)
  assert.match(html, /Kirim Konfirmasi Infaq Lainnya/)
  assert.match(html, /Kembali ke Halaman Kontak/)
  assert.doesNotMatch(html, /<select\b|type="(date|time|month)"|<datalist\b/i)

  const order = ['Nama Pemberi Infaq', 'Nominal', 'Nomor WhatsApp', 'Tanggal', 'Metode Pembayaran', 'Catatan']
  const positions = order.map((label) => html.indexOf(`<dt>${label}</dt>`))
  assert.ok(positions.every((pos) => pos >= 0), `Label ringkasan tidak lengkap: ${positions}`)
  for (let i = 1; i < positions.length; i += 1) {
    assert.ok(positions[i] > positions[i - 1], `Urutan ${order[i]} harus setelah ${order[i - 1]}`)
  }

  const css = readFileSync(new URL('../src/pages/InfaqConfirmationPage.css', import.meta.url), 'utf8')
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 767px)'))
  assert.match(mobileBlock, /\.infaq-confirm-success-actions\s*\{[^}]*display:\s*grid;/)
  assert.match(mobileBlock, /\.infaq-confirm-success-actions\s+\.infaq-confirm-primary-btn[^}]*flex:\s*0 0 auto;[^}]*width:\s*100%;[^}]*min-height:\s*40px;/)
  assert.doesNotMatch(mobileBlock, /\.infaq-confirm-success-actions\s*\{[^}]*flex-direction:\s*column;/)
  assert.match(mobileBlock, /\.infaq-confirm-summary\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/)
  assert.match(mobileBlock, /\.infaq-confirm-summary dt\s*\{[^}]*font-size:\s*11px;/)
  assert.match(mobileBlock, /\.infaq-confirm-summary dd\s*\{[^}]*font-size:\s*13px;/)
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

  // Uji pola Master-Detail (InfaqListRow & InfaqDetailDialog) serta banner padat (InfaqActionResultBanner).
  const { BannerOverflowMenu, InfaqActionResultBanner, InfaqDetailDialog, InfaqListRow } = await server.ssrLoadModule('/src/pages/AdminInfaqConfirmationPage.jsx')

  const waitingItem = {
    id: '10',
    kodeReferensi: 'INF-20261214-01',
    status: 'menunggu',
    donorName: 'Bapak Hasan',
    isAnonymous: false,
    whatsappNumber: '6281234567890',
    claimedAmount: 10000,
    verifiedAmount: null,
    paymentMethod: 'QRIS',
    createdAt: '2026-12-14T03:06:00',
    note: 'Untuk kas masjid',
  }
  const verifiedItem = {
    ...waitingItem,
    id: '11',
    kodeReferensi: 'INF-20261214-02',
    status: 'terverifikasi',
    donorName: 'Hamba Allah',
    isAnonymous: true,
    verifiedAmount: 250000,
    categoryLabel: 'Kas Masjid',
    receiptId: '55',
    receiptNumber: '012',
    transactionId: '90',
    whatsappReplyUrl: 'https://wa.me/6281234567890?text=ok',
  }

  const rowHtml = renderToStaticMarkup(h(InfaqListRow, { item: waitingItem, onSelect: () => {} }))
  assert.match(rowHtml, /Bapak Hasan/)
  assert.match(rowHtml, /QRIS/)
  assert.match(rowHtml, /Rp 10\.000/)
  assert.match(rowHtml, /admin-infaq-status-icon--waiting[^>]*role="img"[^>]*aria-label="Menunggu"/)
  // Kode referensi INF-..., nomor WA, dan tombol aksi disembunyikan dari teks daftar utama (hanya data-infaq-code).
  assert.doesNotMatch(rowHtml, />INF-20261214-01<|6281234567890|Verifikasi &amp; Catat|Belum Terverifikasi|Unduh Kwitansi/)

  const waitingDetailHtml = renderToStaticMarkup(h(MemoryRouter, null, h(InfaqDetailDialog, {
    item: waitingItem,
    onVerify: () => {},
    onUnverify: () => {},
    onClose: () => {},
  })))
  assert.match(waitingDetailHtml, /Detail Konfirmasi Infaq/)
  assert.match(waitingDetailHtml, /INF-20261214-01/)
  assert.match(waitingDetailHtml, /6281234567890/)
  assert.match(waitingDetailHtml, /Untuk kas masjid/)
  assert.match(waitingDetailHtml, /Verifikasi &amp; Catat/)
  assert.match(waitingDetailHtml, /Belum Terverifikasi/)

  const verifiedDetailHtml = renderToStaticMarkup(h(MemoryRouter, null, h(InfaqDetailDialog, {
    item: verifiedItem,
    supportsShare: true,
    onDownload: () => {},
    onShare: () => {},
    onClose: () => {},
  })))
  assert.match(verifiedDetailHtml, /Hamba Allah \(Anonim\)/)
  assert.match(verifiedDetailHtml, /Kas Masjid/)
  assert.match(verifiedDetailHtml, /012/)
  assert.match(verifiedDetailHtml, /Unduh Kwitansi<\/span>/)
  assert.doesNotMatch(verifiedDetailHtml, /Unduh Kwitansi PNG/)
  assert.match(verifiedDetailHtml, /Kirim WA/)
  assert.match(verifiedDetailHtml, /Bagikan/)
  assert.match(verifiedDetailHtml, /Buka Kwitansi<\/span>/)
  assert.doesNotMatch(verifiedDetailHtml, /Buka di Menu Kwitansi/)
  assert.match(verifiedDetailHtml, /Detail Transaksi/)

  const bannerHtml = renderToStaticMarkup(h(MemoryRouter, null, h(InfaqActionResultBanner, {
    actionResult: {
      kind: 'verified',
      kodeReferensi: 'INF-20261214-02',
      donorName: 'Hamba Allah',
      amount: 250000,
      receiptId: '55',
      receiptNumber: '012',
      whatsappUrl: 'https://wa.me/6281234567890?text=ok',
      whatsappMessage: 'Terima kasih',
    },
    supportsShare: true,
    exportingKey: '',
    copiedBanner: false,
    onDownload: () => {},
    onShare: () => {},
    onCopy: () => {},
    onClose: () => {},
  })))
  assert.match(bannerHtml, /Terverifikasi · Rp 250\.000/)
  assert.match(bannerHtml, /Unduh PNG/)
  assert.match(bannerHtml, /Kirim WA/)
  assert.match(bannerHtml, /admin-infaq-banner-overflow-trigger/)

  const emptyOverflowHtml = renderToStaticMarkup(h(MemoryRouter, null, h(BannerOverflowMenu, {
    actionResult: { kind: 'verified', kodeReferensi: 'INF-20261214-03', receiptId: null, whatsappMessage: '' },
    supportsShare: false,
  })))
  assert.equal(emptyOverflowHtml, '')

  const { default: AdminInfaqConfirmationPage } = await server.ssrLoadModule('/src/pages/AdminInfaqConfirmationPage.jsx')
  const pageHtml = renderToStaticMarkup(h(
    MemoryRouter,
    { initialEntries: ['/admin/konfirmasi-infaq'] },
    h(Routes, null, h(Route, {
      element: h(Outlet, { context: { dashboard: { categories: [] }, reloadWorkspace() {}, setPendingInfaqCount() {} } }),
    }, h(Route, { path: '*', element: h(AdminInfaqConfirmationPage) })))
  ))
  assert.match(pageHtml, /<h2>Konfirmasi Infaq<\/h2>/)
  assert.doesNotMatch(pageHtml, /Muat Ulang/)
  assert.doesNotMatch(pageHtml, /<select\b|type="(date|time|month)"|<datalist\b/)
})
