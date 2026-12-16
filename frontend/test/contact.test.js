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
let getPublicContent
let ContactPage
let Navbar
before(async () => {
  server = await createTestServer('mock')
  ;({ getPublicContent } = await server.ssrLoadModule('/src/services/publicContentService.js'))
  ;({ default: ContactPage } = await server.ssrLoadModule('/src/pages/ContactPage.jsx'))
  ;({ default: Navbar } = await server.ssrLoadModule('/src/components/Navbar.jsx'))
})
after(async () => { await server?.close() })

function renderPage(context) {
  const page = h(Route, { path: 'kontak', element: h(ContactPage) })
  const layout = h(Route, { element: h(Outlet, { context }) }, page)
  return renderToStaticMarkup(h(MemoryRouter, { initialEntries: ['/kontak'] }, h(Navbar), h(Routes, null, layout)))
}

test('Kontak langsung tersedia dengan menu aktif dan placeholder tanpa tujuan transaksi/peta', async () => {
  const content = await getPublicContent()
  const html = renderPage({ content, error: '' })
  assert.equal((html.match(/<h1\b/g) || []).length, 1)
  assert.equal((html.match(/class="contact-information-row"/g) || []).length, 3)
  assert.match(html, /aria-current="page"[^>]*class="nav-link is-active"[^>]*href="\/kontak"/)
  for (const text of ['Infaq', 'Pindai QRIS', 'Transfer Bank', 'Nama bank', 'Nomor rekening', 'Atas nama', 'Data belum dikonfirmasi']) assert.ok(html.includes(text))
  assert.doesNotMatch(html, /Scan QRIS|>Donasi<|Infak/i)
  assert.match(html, /<button[^>]*disabled=""[^>]*>Buka Google Maps/)
  assert.doesNotMatch(html, /<iframe|href="https?:|href="tel:|href="https:\/\/wa|download=|qris-donasi/)
  assert.equal((html.match(/<img\b/g) || []).length, 1)
})

test('card Transfer Bank tidak menampilkan badge Terkonfirmasi serta mendukung 1 atau 2 rekening dengan sekat tengah', async () => {
  const base = await getPublicContent()

  const oneBank = structuredClone(base)
  oneBank.contact.donation.bank = { verified: true, name: 'Bank Syariah Indonesia', number: '7123456789', recipient: 'Takmir Masjid Al-Hidayah' }
  oneBank.contact.donation.bank2 = { verified: false, name: 'Bank Tersembunyi', number: '9999999999', recipient: 'Tidak Aktif' }
  const htmlOne = renderPage({ content: oneBank, error: '' })
  assert.doesNotMatch(htmlOne, /Terkonfirmasi/)
  assert.equal((htmlOne.match(/class="contact-chip"/g) || []).length, 0)
  assert.equal((htmlOne.match(/class="contact-bank"/g) || []).length, 1)
  assert.doesNotMatch(htmlOne, /contact-bank-list|contact-bank-divider|Bank Tersembunyi/)
  assert.ok(htmlOne.includes('Bank Syariah Indonesia'))
  assert.ok(htmlOne.includes('7123456789'))

  const twoBanks = structuredClone(base)
  twoBanks.contact.donation.bank = { verified: true, name: 'Bank Syariah Indonesia', number: '7123456789', recipient: 'Masjid Al-Hidayah' }
  twoBanks.contact.donation.bank2 = { verified: true, name: 'Bank BPD DIY Syariah', number: '8001122334', recipient: 'Panitia Pembangunan' }
  const htmlTwo = renderPage({ content: twoBanks, error: '' })
  assert.doesNotMatch(htmlTwo, /Terkonfirmasi/)
  assert.equal((htmlTwo.match(/class="contact-chip"/g) || []).length, 0)
  assert.equal((htmlTwo.match(/class="contact-bank-list"/g) || []).length, 1)
  assert.equal((htmlTwo.match(/class="contact-bank-divider"/g) || []).length, 1)
  assert.equal((htmlTwo.match(/class="contact-bank"/g) || []).length, 2)
  for (const text of ['Bank Syariah Indonesia', '7123456789', 'Bank BPD DIY Syariah', '8001122334', 'Panitia Pembangunan']) {
    assert.ok(htmlTwo.includes(text))
  }

  const viaArray = structuredClone(base)
  viaArray.contact.donation.banks = [
    { verified: true, name: 'Bank Muamalat', number: '1112223334', recipient: 'Kas Masjid' },
    { verified: true, name: 'BRI Syariah', number: '5556667778', recipient: 'Infaq Masjid' },
  ]
  const htmlArray = renderPage({ content: viaArray, error: '' })
  assert.equal((htmlArray.match(/class="contact-bank-divider"/g) || []).length, 1)
  assert.ok(htmlArray.includes('Bank Muamalat') && htmlArray.includes('BRI Syariah'))

  const fourBanks = structuredClone(base)
  fourBanks.contact.donation.banks = [
    { verified: true, name: 'BPD DIY', number: '065221001019', recipient: 'Masjid Al-Hidayah' },
    { verified: true, name: 'BSI', number: '007123456789', recipient: 'Takmir Masjid Al-Hidayah' },
    { verified: true, name: 'Bank Muamalat', number: '511000223344', recipient: 'Lazis Masjid' },
    { verified: true, name: 'BRI', number: '002901001234', recipient: 'Operasional Masjid' },
  ]
  const htmlFour = renderPage({ content: fourBanks, error: '' })
  assert.equal((htmlFour.match(/class="contact-bank-grid"/g) || []).length, 1)
  assert.equal((htmlFour.match(/class="contact-bank"/g) || []).length, 4)
  for (const text of ['BPD DIY', '065221001019', 'BSI', 'Bank Muamalat', 'BRI']) {
    assert.ok(htmlFour.includes(text))
  }
})

test('nilai QRIS, rekening dan kontak yang belum dikonfirmasi tidak ditampilkan', async () => {
  const content = await getPublicContent()
  content.contact.donation.qris.imageSrc = '/aset-uji-belum-disetujui.jpg'
  Object.assign(content.contact.donation.bank, { name: 'BANK_UJI_TERSEMBUNYI', number: 'REKENING_UJI_TERSEMBUNYI', recipient: 'PENERIMA_UJI_TERSEMBUNYI' })
  content.contact.information.forEach((item) => { item.value = 'KONTAK_UJI_TERSEMBUNYI'; item.note = 'CATATAN_UJI_TERSEMBUNYI' })
  const html = renderPage({ content, error: '' })
  assert.doesNotMatch(html, /aset-uji-belum-disetujui|UJI_TERSEMBUNYI/)
  const fresh = await getPublicContent()
  assert.equal(fresh.contact.donation.qris.imageSrc, null)
  assert.equal(fresh.contact.donation.bank.number, null)
})

test('Kontak menangani loading, error, data kosong dan bagian yang belum tersedia', async () => {
  assert.match(renderPage({ content: null, error: '' }), /role="status".*Memuat informasi kontak/)
  assert.match(renderPage({ content: null, error: 'Gagal memuat kontak.' }), /role="alert".*Gagal memuat kontak/)
  assert.match(renderPage({ content: {}, error: '' }), /Informasi kontak dan infaq belum tersedia/)
  const content = await getPublicContent()
  content.contact.donation = null
  content.contact.information = []
  const html = renderPage({ content, error: '' })
  assert.ok(html.includes('Informasi kontak belum tersedia.'))
  assert.ok(html.includes('Data belum dikonfirmasi'))
})

test('service Kontak tetap mendukung pembatalan dan mode API memanggil /api/public/content', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(getPublicContent({ signal: controller.signal }), { name: 'AbortError' })
  const apiServer = await createTestServer('api')
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (url === '/api/public/agenda') {
      return new Response(JSON.stringify({ success: true, data: { description: '', groups: [] } }), { status: 200 })
    }
    return new Response(JSON.stringify({ success: false, error: { message: 'Gagal memuat konten.' } }), { status: 500 })
  }
  try {
    const service = await apiServer.ssrLoadModule('/src/services/publicContentService.js')
    await assert.rejects(service.getPublicContent(), /Gagal memuat konten/)
  } finally { globalThis.fetch = originalFetch; await apiServer.close() }
})

test('pengantar seksi Takmir dinamis mengikuti contact.introduction dan status verifikasi informasi kontak (D-18) serta Scan QRIS tanpa chip (B-02)', async () => {
  const base = await getPublicContent()

  // 1) contact.introduction terisi -> dipakai sebagai pengantar
  const withIntro = structuredClone(base)
  withIntro.contact.introduction = 'Hubungi sekretariat takmir setiap hari kerja.'
  const htmlIntro = renderPage({ content: withIntro, error: '' })
  assert.match(htmlIntro, /class="contact-takmir-description">Hubungi sekretariat takmir setiap hari kerja\./)
  assert.equal((htmlIntro.match(/class="contact-chip"/g) || []).length, 0)

  // 2) contact.introduction kosong namun ada kontak terverifikasi -> teks pengantar normal (bukan "menunggu konfirmasi")
  const verifiedOnly = structuredClone(base)
  verifiedOnly.contact.introduction = ''
  verifiedOnly.contact.information[0] = { id: 'address', label: 'Alamat', verified: true, value: 'Sorolaten, Sidokarto, Godean' }
  const htmlVerified = renderPage({ content: verifiedOnly, error: '' })
  assert.match(htmlVerified, /Silakan hubungi pengurus takmir melalui informasi kontak dan jam layanan berikut\./)
  assert.doesNotMatch(htmlVerified, /Informasi kontak dan jam layanan menunggu konfirmasi pengurus masjid/)

  // 3) contact.introduction kosong dan semua informasi belum terverifikasi -> tampilkan pesan menunggu konfirmasi
  const unverified = structuredClone(base)
  unverified.contact.introduction = ''
  unverified.contact.information = unverified.contact.information.map((item) => ({ ...item, verified: false, value: null }))
  const htmlUnverified = renderPage({ content: unverified, error: '' })
  assert.match(htmlUnverified, /Informasi kontak dan jam layanan menunggu konfirmasi pengurus masjid\./)
})

test('peta lokasi menampilkan embed Google Maps, label peta, dan tombol action-button saat lokasi terverifikasi', async () => {
  const base = await getPublicContent()
  const withLocation = structuredClone(base)
  withLocation.contact.location = {
    verified: true,
    url: 'https://www.google.com/maps/place/Masjid+Al-Hidayah/@-7.775123,110.295456,17z',
    label: 'Masjid Al-Hidayah Sorolaten',
    embedUrl: 'https://maps.google.com/maps?q=-7.775123%2C110.295456&t=&z=16&ie=UTF8&iwloc=&output=embed',
  }
  const html = renderPage({ content: withLocation, error: '' })
  assert.match(html, /<iframe[^>]*class="contact-map-frame"[^>]*src="https:\/\/maps\.google\.com\/maps\?q=-7\.775123%2C110\.295456[^"]*output=embed"/)
  assert.match(html, /class="contact-map-label"[^>]*>.*Masjid Al-Hidayah Sorolaten/)
  assert.match(html, /<a class="action-button action-button--solid" href="https:\/\/www\.google\.com\/maps\/place\/Masjid\+Al-Hidayah\/@-7\.775123,110\.295456,17z"/)
})

test('card Telepon / WhatsApp tetap 1 card untuk 1 atau 2 kontak dengan sanitasi href tel: dan tanpa duplikasi item.value', async () => {
  const base = await getPublicContent()

  // 1) Hanya 1 kontak terisi: tetap 3 card info, 1 item kontak tanpa duplikasi, tautan tel: tersanitasi
  const onePhone = structuredClone(base)
  onePhone.contact.phones = [{ verified: true, number: '(0274) 765-432', note: 'Sekretariat Takmir' }]
  onePhone.contact.information[1] = { id: 'phone', label: 'Telepon / WhatsApp', verified: true, value: '(0274) 765-432', note: 'Sekretariat Takmir' }
  const htmlOne = renderPage({ content: onePhone, error: '' })
  assert.equal((htmlOne.match(/class="contact-information-row"/g) || []).length, 3)
  assert.equal((htmlOne.match(/class="contact-phone-item"/g) || []).length, 1)
  assert.equal((htmlOne.match(/\(0274\) 765-432/g) || []).length, 1)
  assert.match(htmlOne, /href="tel:0274765432"/)
  assert.ok(htmlOne.includes('Sekretariat Takmir'))

  // 2) 2 kontak terisi: tetap 1 card Telepon / WhatsApp (total 3 card), 2 item berurutan, + di awal dipertahankan pada tel:
  const twoPhones = structuredClone(base)
  twoPhones.contact.phones = [
    { verified: true, number: '0812-1111-2222', note: 'H. Ahmad (Ketua)' },
    { verified: true, number: '+62 813-9876-5432', note: 'Ibu Siti (Bendahara)' },
  ]
  twoPhones.contact.information[1] = { id: 'phone', label: 'Telepon / WhatsApp', verified: true, value: '0812-1111-2222', note: 'H. Ahmad (Ketua)' }
  const htmlTwo = renderPage({ content: twoPhones, error: '' })
  assert.equal((htmlTwo.match(/class="contact-information-row"/g) || []).length, 3)
  assert.equal((htmlTwo.match(/class="contact-phone-item"/g) || []).length, 2)
  assert.equal((htmlTwo.match(/0812-1111-2222/g) || []).length, 1)
  assert.match(htmlTwo, /href="tel:081211112222"/)
  assert.match(htmlTwo, /href="tel:\+6281398765432"/)
  assert.ok(htmlTwo.includes('H. Ahmad (Ketua)'))
  assert.ok(htmlTwo.includes('Ibu Siti (Bendahara)'))

  // 3) Keduanya kosong (phones = []): tetap placeholder aman tanpa href tel:
  const emptyPhones = structuredClone(base)
  emptyPhones.contact.phones = []
  const htmlEmpty = renderPage({ content: emptyPhones, error: '' })
  assert.equal((htmlEmpty.match(/class="contact-information-row"/g) || []).length, 3)
  assert.doesNotMatch(htmlEmpty, /href="tel:|contact-phone-item/)
})
