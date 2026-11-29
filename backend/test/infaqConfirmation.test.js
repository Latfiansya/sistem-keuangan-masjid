import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { createTestRepositories } from './helpers/testRepositories.js'
import {
  buildInfaqReferenceCode,
  buildWhatsappUrl,
  decodeConfirmationNote,
  encodeConfirmationNote,
  getInfaqReferencePrefix,
  nextInfaqSequence,
  normalizeIndonesianWhatsapp,
  renderInfaqWhatsappMessage,
} from '../src/utils/infaqWhatsapp.js'

describe('Utilitas WhatsApp & catatan Konfirmasi Infaq', () => {
  it('menormalisasi berbagai format nomor WhatsApp Indonesia ke ^62[0-9]{7,13}$', () => {
    assert.equal(normalizeIndonesianWhatsapp('0812-5215-5394'), '6281252155394')
    assert.equal(normalizeIndonesianWhatsapp('+62 812 5215 5394'), '6281252155394')
    assert.equal(normalizeIndonesianWhatsapp('6281252155394'), '6281252155394')
    assert.equal(normalizeIndonesianWhatsapp('006281252155394'), '6281252155394')
    assert.equal(normalizeIndonesianWhatsapp('81252155394'), '6281252155394')
    assert.equal(normalizeIndonesianWhatsapp('08123'), null)
    assert.equal(normalizeIndonesianWhatsapp('abc12345678'), null)
    assert.equal(normalizeIndonesianWhatsapp('+14155552671'), null)
  })

  it('menyandi dan mendekode metode pembayaran + catatan dalam batas 500 karakter', () => {
    const encoded = encodeConfirmationNote('QRIS', 'Infaq pembangunan masjid')
    assert.equal(encoded, '[Metode: QRIS]\nInfaq pembangunan masjid')
    assert.deepEqual(decodeConfirmationNote(encoded), {
      paymentMethod: 'QRIS',
      note: 'Infaq pembangunan masjid',
    })

    const longEncoded = encodeConfirmationNote('Transfer Bank', 'A'.repeat(600))
    assert.ok(longEncoded.length <= 500)
    assert.equal(decodeConfirmationNote(longEncoded).paymentMethod, 'Transfer Bank')
  })

  it('membentuk kode referensi urutan harian bersih INF-YYYYMMDD-01 -> 02 -> 100 tanpa huruf acak', () => {
    const fixedDate = new Date('2026-11-29T05:00:00.000Z')
    const prefix = getInfaqReferencePrefix(fixedDate)
    assert.equal(prefix, 'INF-20261129-')
    assert.equal(nextInfaqSequence([], prefix), 1)
    assert.equal(buildInfaqReferenceCode(fixedDate, 1), 'INF-20261129-01')
    assert.equal(buildInfaqReferenceCode(fixedDate, 2), 'INF-20261129-02')
    assert.equal(buildInfaqReferenceCode(fixedDate, 99), 'INF-20261129-99')
    assert.equal(buildInfaqReferenceCode(fixedDate, 100), 'INF-20261129-100')

    // Mengabaikan kode huruf acak lama dan tanggal lain, melanjutkan urutan numerik tertinggi hari ini
    assert.equal(
      nextInfaqSequence(['INF-20261129-ASQK', 'INF-20261128-09', 'INF-20261129-01', 'INF-20261129-02'], prefix),
      3
    )
    assert.equal(
      nextInfaqSequence(['INF-20261129-99'], prefix),
      100
    )
  })

  it('merender template WA dengan multi-alias, sisipan field wajib, dan pengingat bukti tanpa bracket bocor', () => {
    const legacyTemplate = 'Assalamu’alaikum, infaq dari [Nama donatur] sebesar [Nominal].\nCatatan: [Catatan]\nTerima kasih.'
    const rendered = renderInfaqWhatsappMessage(
      legacyTemplate,
      {
        kodeReferensi: 'INF-20261129-01',
        donorName: 'Budi Santoso',
        whatsappNumber: '628123456789',
        dateDisplay: '29 November 2026',
        amount: 250000,
        paymentMethod: 'QRIS',
        note: '',
      },
      { mode: 'confirmation' }
    )
    assert.ok(rendered.includes('Budi Santoso'))
    assert.ok(rendered.includes('Rp 250.000'))
    assert.ok(rendered.includes('Kode Referensi: INF-20261129-01'))
    assert.ok(rendered.includes('Tanggal: 29 November 2026'))
    assert.ok(rendered.includes('Metode Pembayaran: QRIS'))
    assert.match(rendered, /bukti/i)
    assert.doesNotMatch(rendered, /\[[^\]]+\]/)
    assert.doesNotMatch(rendered, /Catatan:/)

    const waUrl = buildWhatsappUrl('081252155394', rendered)
    assert.match(waUrl, /^https:\/\/wa\.me\/6281252155394\?text=/)
    assert.ok(decodeURIComponent(waUrl.split('?text=')[1]).includes('INF-20261129-01'))
  })
})

describe('End-to-end API Konfirmasi Infaq (Publik <-> Admin)', () => {
  let server
  let baseUrl
  let repositories

  before(async () => {
    repositories = createTestRepositories()
    await repositories.adminSettingsRepository.saveWebsiteSettings({
      whatsapp: '',
      email: '',
      address: 'Sorolaten',
      mapsUrl: '',
      phone: '081252155394',
      phoneNote: '',
      hours: '',
      mapLabel: '',
      publicReportEnabled: true,
    })
    await repositories.adminSettingsRepository.saveDonationSettings({
      qrisFile: null,
      qrisEnabled: true,
      bankAccounts: [],
      bankName: '',
      accountNumber: '',
      accountName: '',
      bankName2: '',
      accountNumber2: '',
      accountName2: '',
      bankEnabled: true,
      whatsappNumber: '',
      whatsappEnabled: true,
      messageTemplate:
        'Assalamu’alaikum Takmir, konfirmasi infaq [Kode Referensi] dari [Nama pemberi infaq] sebesar [Nominal] via [Metode pembayaran] tanggal [Tanggal]. Catatan: [Catatan]',
      verifiedMessageTemplate:
        'Terima kasih [Nama pemberi infaq], infaq [Kode Referensi] sebesar [Nominal] telah kami verifikasi.',
      unverifiedMessageTemplate:
        'Halo [Nama pemberi infaq], mohon kirim bukti transfer untuk konfirmasi [Kode Referensi] sebesar [Nominal].',
      donationNote: 'Simpan bukti transfer Anda.',
    })
    const app = createApp({ repositories, infaqRateLimitMax: 20 })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}/api`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  })

  it('memvalidasi input publik, mengabaikan honeypot dengan aman, dan menyimpan konfirmasi nama asli & Hamba Allah', async () => {
    // 1) Validasi gagal -> 400
    const badWa = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Ahmad',
        isAnonymous: false,
        whatsappNumber: '12345',
        amount: 50000,
        paymentMethod: 'QRIS',
      }),
    })
    assert.equal(badWa.status, 400)

    const badAmount = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Ahmad',
        isAnonymous: false,
        whatsappNumber: '081234567890',
        amount: 0,
        paymentMethod: 'QRIS',
      }),
    })
    assert.equal(badAmount.status, 400)

    // 2) Honeypot terisi -> 201 ignored=true, TIDAK tersimpan di daftar admin
    const botRes = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Spam Bot',
        isAnonymous: false,
        whatsappNumber: '081234567890',
        amount: 999999,
        paymentMethod: 'QRIS',
        website: 'https://spam.invalid',
      }),
    })
    assert.equal(botRes.status, 201)
    assert.equal((await botRes.json()).data.ignored, true)

    const listAfterBot = await (await fetch(`${baseUrl}/admin/infaq-confirmations`)).json()
    assert.equal(listAfterBot.data.items.length, 0)

    // 3) Konfirmasi #1: nama asli + QRIS
    const sub1Res = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Ahmad Fauzi',
        isAnonymous: false,
        whatsappNumber: '0812-3456-7890',
        amount: 150000,
        paymentMethod: 'QRIS',
        note: 'Untuk pembangunan serambi',
      }),
    })
    assert.equal(sub1Res.status, 201)
    const sub1 = (await sub1Res.json()).data
    assert.match(sub1.kodeReferensi, /^INF-\d{8}-01$/)
    assert.equal(sub1.donorName, 'Ahmad Fauzi')
    assert.equal(sub1.whatsappNumber, '6281234567890')
    assert.equal(sub1.paymentMethod, 'QRIS')
    assert.match(sub1.whatsappUrl, /^https:\/\/wa\.me\/6281252155394\?text=/)
    assert.ok(sub1.whatsappMessage.includes(sub1.kodeReferensi))
    assert.ok(sub1.whatsappMessage.includes('Rp 150.000'))
    assert.ok(sub1.whatsappMessage.includes('QRIS'))

    // 4) Konfirmasi #2: Hamba Allah + Transfer Bank -> urutan otomatis -02
    const sub2Res = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Tidak Boleh Muncul',
        isAnonymous: true,
        whatsappNumber: '+62 857-0001-2233',
        amount: 275000,
        paymentMethod: 'Transfer Bank',
        note: 'Infaq rutin',
      }),
    })
    assert.equal(sub2Res.status, 201)
    const sub2 = (await sub2Res.json()).data
    assert.match(sub2.kodeReferensi, /^INF-\d{8}-02$/)
    assert.equal(sub2.donorName, 'Hamba Allah')
    assert.equal(sub2.isAnonymous, true)
    assert.equal(sub2.whatsappNumber, '6285700012233')

    // 5) Daftar admin menampilkan 2 item menunggu + pendingCount = 2
    const listRes = await fetch(`${baseUrl}/admin/infaq-confirmations`)
    assert.equal(listRes.status, 200)
    const listData = (await listRes.json()).data
    assert.equal(listData.pendingCount, 2)
    assert.equal(listData.counts.menunggu, 2)
    assert.equal(listData.items.length, 2)
  })

  it('menandai Belum Terverifikasi tanpa menyentuh kas, lalu memverifikasi atomik & mengizinkan hapus transaksi hasil verifikasi infaq (200 OK)', async () => {
    const beforeDash = (await (await fetch(`${baseUrl}/admin/dashboard`)).json()).data
    const beforeReceipts = (await (await fetch(`${baseUrl}/admin/receipts`)).json()).data
    const listData = (await (await fetch(`${baseUrl}/admin/infaq-confirmations`)).json()).data
    const item1 = listData.items.find((item) => item.donorName === 'Ahmad Fauzi')
    const item2 = listData.items.find((item) => item.isAnonymous === true)
    assert.ok(item1 && item2)

    // 1) Tandai item #1 Belum Terverifikasi -> saldo & kwitansi tidak berubah
    const unvRes = await fetch(`${baseUrl}/admin/infaq-confirmations/${item1.id}/mark-unverified`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminNote: 'Mutasi QRIS belum terlihat' }),
    })
    assert.equal(unvRes.status, 200)
    const unvData = (await unvRes.json()).data
    assert.equal(unvData.confirmation.status, 'belum_terverifikasi')
    assert.match(unvData.whatsappUrl, /^https:\/\/wa\.me\/6281234567890\?text=/)
    assert.ok(unvData.whatsappMessage.includes(item1.kodeReferensi))

    const afterUnvDash = (await (await fetch(`${baseUrl}/admin/dashboard`)).json()).data
    const afterUnvReceipts = (await (await fetch(`${baseUrl}/admin/receipts`)).json()).data
    assert.equal(afterUnvDash.totals.closingBalance, beforeDash.totals.closingBalance)
    assert.equal(afterUnvReceipts.length, beforeReceipts.length)

    // 2) Verifikasi atomik item #2 (Hamba Allah)
    const verRes = await fetch(`${baseUrl}/admin/infaq-confirmations/${item2.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        verifiedAmount: 275000,
        categoryId: 'mosque',
        paymentMethod: 'Transfer Bank',
        adminNote: 'Mutasi BPD DIY cocok',
      }),
    })
    assert.equal(verRes.status, 200)
    const verData = (await verRes.json()).data
    assert.equal(verData.confirmation.status, 'terverifikasi')
    assert.equal(verData.confirmation.verifiedAmount, 275000)
    assert.equal(verData.transaction.description, 'Infaq dari Hamba Allah')
    assert.ok(verData.transaction.notes.includes(`Ref: ${item2.kodeReferensi}`))
    assert.ok(verData.transaction.notes.includes('Mutasi BPD DIY cocok'))
    assert.equal(verData.receipt.payer, 'Hamba Allah')
    assert.equal(verData.receipt.method, 'Transfer')
    assert.equal(verData.receipt.transactionId, verData.transaction.id)
    assert.match(verData.whatsappUrl, /^https:\/\/wa\.me\/6285700012233\?text=/)

    // 3) Saldo naik & transaksi bisa dicari dengan Ref: INF-... di laporan admin
    const afterVerDash = (await (await fetch(`${baseUrl}/admin/dashboard`)).json()).data
    assert.equal(afterVerDash.totals.closingBalance, beforeDash.totals.closingBalance + 275000)

    const reportSearch = (await (await fetch(`${baseUrl}/admin/finance/report?startDate=2026-01-01&endDate=2026-12-31&query=${encodeURIComponent(item2.kodeReferensi)}`)).json()).data
    assert.ok(reportSearch.transactions.some((trx) => trx.id === verData.transaction.id))

    // 4) Double-verify -> 409 CONFLICT
    const doubleVer = await fetch(`${baseUrl}/admin/infaq-confirmations/${item2.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verifiedAmount: 275000, categoryId: 'mosque' }),
    })
    assert.equal(doubleVer.status, 409)

    // 5) Mark-unverified pada item sudah terverifikasi -> 409 CONFLICT
    const revertVer = await fetch(`${baseUrl}/admin/infaq-confirmations/${item2.id}/mark-unverified`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminNote: 'Coba ubah' }),
    })
    assert.equal(revertVer.status, 409)

    // 6) Hapus transaksi yang berasal dari verifikasi infaq -> sukses 200 OK, saldo kembali utuh, riwayat konfirmasi tetap tersimpan
    const delTx = await fetch(`${baseUrl}/admin/transactions/${verData.transaction.id}`, {
      method: 'DELETE',
    })
    assert.equal(delTx.status, 200)
    assert.equal((await delTx.json()).data.deletedId, verData.transaction.id)

    const afterDelDash = (await (await fetch(`${baseUrl}/admin/dashboard`)).json()).data
    assert.equal(afterDelDash.totals.closingBalance, beforeDash.totals.closingBalance)

    const afterDelList = (await (await fetch(`${baseUrl}/admin/infaq-confirmations`)).json()).data
    const detachedItem = afterDelList.items.find((item) => item.id === item2.id)
    assert.equal(detachedItem.status, 'terverifikasi')
    assert.equal(detachedItem.transactionId, null)

    // 7) Item #1 yang sebelumnya belum_terverifikasi tetap boleh diverifikasi kemudian
    const ver1Res = await fetch(`${baseUrl}/admin/infaq-confirmations/${item1.id}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verifiedAmount: 150000, categoryId: 'mosque', paymentMethod: 'QRIS' }),
    })
    assert.equal(ver1Res.status, 200)
    const ver1Data = (await ver1Res.json()).data
    assert.equal(ver1Data.transaction.description, 'Infaq dari Ahmad Fauzi')
    assert.equal(ver1Data.receipt.method, 'QRIS')
  })

  it('menolak 403 saat konfirmasi WA dinonaktifkan dan 429 saat melampaui rate limit', async () => {
    // 1) Nonaktifkan konfirmasi WA -> 403
    const current = await repositories.adminSettingsRepository.getDonationSettings()
    await repositories.adminSettingsRepository.saveDonationSettings({ ...current, whatsappEnabled: false })
    const disabledRes = await fetch(`${baseUrl}/public/infaq-confirmations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donorName: 'Uji Nonaktif',
        isAnonymous: false,
        whatsappNumber: '081234567890',
        amount: 50000,
        paymentMethod: 'QRIS',
      }),
    })
    assert.equal(disabledRes.status, 403)

    // 2) Rate limit pada instance khusus (maxAttempts = 2)
    const limitedRepos = createTestRepositories()
    await limitedRepos.adminSettingsRepository.saveWebsiteSettings({
      whatsapp: '', email: '', address: 'Sorolaten', mapsUrl: '',
      phone: '081252155394', phoneNote: '', hours: '', mapLabel: '', publicReportEnabled: true,
    })
    const limitedDonation = await limitedRepos.adminSettingsRepository.getDonationSettings()
    await limitedRepos.adminSettingsRepository.saveDonationSettings({
      ...limitedDonation,
      whatsappEnabled: true,
    })
    const limitedApp = createApp({ repositories: limitedRepos, infaqRateLimitMax: 2, infaqRateLimitWindowMs: 60_000 })
    const limitedServer = limitedApp.listen(0, '127.0.0.1')
    await new Promise((resolve) => limitedServer.once('listening', resolve))
    try {
      const url = `http://127.0.0.1:${limitedServer.address().port}/api/public/infaq-confirmations`
      const body = JSON.stringify({
        donorName: 'Rate Test',
        isAnonymous: false,
        whatsappNumber: '081234567890',
        amount: 10000,
        paymentMethod: 'QRIS',
      })
      assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status, 201)
      assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status, 201)
      assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status, 429)
    } finally {
      await new Promise((resolve) => limitedServer.close(resolve))
    }
  })

  it('API laporan keuangan publik tidak pernah mengekspos kolom notes atau keterangan', async () => {
    const pubRepos = createTestRepositories()
    const { hashPassword } = await import('../src/utils/passwordHash.js')
    const pubApp = createApp({
      repositories: pubRepos,
      reportPasswordHash: hashPassword('KODE-UJI-2026'),
    })
    const pubServer = pubApp.listen(0, '127.0.0.1')
    await new Promise((resolve) => pubServer.once('listening', resolve))
    try {
      const origin = `http://127.0.0.1:${pubServer.address().port}`
      const gateRes = await fetch(`${origin}/api/public/report/check-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'KODE-UJI-2026' }),
      })
      assert.equal(gateRes.status, 200)
      const cookie = gateRes.headers.get('set-cookie')?.split(';')[0]
      assert.ok(cookie)

      const res = await fetch(`${origin}/api/public/finance/report?startDate=2026-04-01&endDate=2026-04-30`, {
        headers: { Cookie: cookie },
      })
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.ok(body.data.transactions.length > 0)
      for (const trx of body.data.transactions) {
        assert.equal('notes' in trx, false)
        assert.equal('keterangan' in trx, false)
      }
    } finally {
      await new Promise((resolve) => pubServer.close(resolve))
    }
  })
})
