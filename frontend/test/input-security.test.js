import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server
let mods

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
    define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify('mock') },
  })
  mods = {
    security: await server.ssrLoadModule('/src/utils/inputSecurity.js'),
    auth: await server.ssrLoadModule('/src/services/adminAuthService.js'),
    accounts: await server.ssrLoadModule('/src/services/adminAccountsService.js'),
    reportAccess: await server.ssrLoadModule('/src/services/adminReportAccessService.js'),
    infaq: await server.ssrLoadModule('/src/services/infaqConfirmationService.js'),
    category: await server.ssrLoadModule('/src/services/adminCategoryService.js'),
    tx: await server.ssrLoadModule('/src/services/adminTransactionService.js'),
    transfer: await server.ssrLoadModule('/src/services/adminTransferService.js'),
    agenda: await server.ssrLoadModule('/src/services/agendaService.js'),
    profile: await server.ssrLoadModule('/src/services/adminProfileService.js'),
    profileContent: await server.ssrLoadModule('/src/services/adminProfileContentService.js'),
    website: await server.ssrLoadModule('/src/services/adminWebsiteSettingsService.js'),
    donation: await server.ssrLoadModule('/src/services/adminDonationService.js'),
    receipt: await server.ssrLoadModule('/src/utils/adminReceipt.js'),
  }
})

after(async () => { await server?.close() })

test('inputSecurity menolak payload berbahaya dan mengizinkan teks wajar bahasa Indonesia', () => {
  const { hasDangerousInput, validateAdminPasswordStrength, validateReportAccessCodeStrength } = mods.security
  for (const safe of ["Infaq Jum'at", 'H. Ahmad & Ibu Siti (Sorolaten)', 'Rp 50.000,- / bulan', 'Baris 1\nBaris 2', 'Mohon cek telepon']) {
    assert.equal(hasDangerousInput(safe), false, safe)
  }
  for (const bad of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', 'javascript:alert(1)', 'vbscript:1', 'data:text/html,hi', 'x onclick=1']) {
    assert.equal(hasDangerousInput(bad), true, bad)
  }

  assert.ok(validateAdminPasswordStrength('aaaaaaaa', 'a@b.c'))
  assert.ok(validateAdminPasswordStrength('Password123', 'a@b.c'))
  assert.ok(validateAdminPasswordStrength('admin@masjid.id', 'admin@masjid.id'))
  assert.equal(validateAdminPasswordStrength('TakmirAman#2026', 'admin@masjid.id'), '')

  assert.ok(validateReportAccessCodeStrength('123456'))
  assert.ok(validateReportAccessCodeStrength('12345678'))
  assert.ok(validateReportAccessCodeStrength('demo123'))
  assert.ok(validateReportAccessCodeStrength('abcdefgh'))
  assert.equal(validateReportAccessCodeStrength('sorolaten2026'), '')
})

test('validateAdminLogin tetap mengizinkan karakter <> di password untuk kompatibilitas akun lama', () => {
  assert.deepEqual(mods.auth.validateAdminLogin({ email: 'admin@masjid.id', password: "spasi & '<> tetap" }), {})
})

test('validateAdminAccountForm & validateReportAccessCode sinkron dengan kebijakan PT-07', () => {
  const weakCreate = mods.accounts.validateAdminAccountForm({ name: 'Ahmad', email: 'a@b.id', password: 'aaaaaaaa', role: 'Admin' })
  assert.ok(weakCreate.password)

  const okCreate = mods.accounts.validateAdminAccountForm({ name: "Ma'ruf", email: 'a@b.id', password: 'PasswordKuat1!', role: 'Admin' })
  assert.deepEqual(okCreate, {})

  const okEditNoPw = mods.accounts.validateAdminAccountForm({ name: 'Ahmad', email: 'a@b.id', password: '', role: 'Admin' }, { isEdit: true })
  assert.deepEqual(okEditNoPw, {})

  const weakEditPw = mods.accounts.validateAdminAccountForm({ name: 'Ahmad', email: 'a@b.id', password: 'Password123', role: 'Admin' }, { isEdit: true })
  assert.ok(weakEditPw.password)

  const xssName = mods.accounts.validateAdminAccountForm({ name: '<script>', email: 'a@b.id', password: 'PasswordKuat1!', role: 'Admin' })
  assert.ok(xssName.name)

  assert.ok(mods.reportAccess.validateReportAccessCode('123456'))
  assert.equal(mods.reportAccess.validateReportAccessCode('masjidAman2026'), '')
})

test('validator seluruh form frontend menolak XSS dan meloloskan tanda baca wajar', () => {
  assert.ok(mods.infaq.validatePublicInfaqForm({ donorName: '<script>', whatsappNumber: '081234567890', amount: '10000', paymentMethod: 'Transfer Bank' }).donorName)
  assert.deepEqual(mods.infaq.validatePublicInfaqForm({ donorName: "Jamaah Jum'at", whatsappNumber: '081234567890', amount: '10000', paymentMethod: 'Transfer Bank', note: 'Semoga berkah & lancar!' }), {})

  assert.ok(mods.category.validateAdminCategory({ name: '<b>Kas</b>', color: 'green' }, []).name)
  assert.deepEqual(mods.category.validateAdminCategory({ name: "Infaq Jum'at", color: 'green' }, []), {})

  assert.ok(mods.tx.validateAdminTransaction({ date: '2026-09-20', categoryId: 'mosque', description: '<img src=x>', amount: '10000' }, [{ id: 'mosque' }], 'income').description)
  assert.ok(mods.transfer.validateAdminTransfer({ date: '2026-09-20', fromCategoryId: 'a', toCategoryId: 'b', amount: '1000', note: 'onclick=alert(1)' }, [{ id: 'a', label: 'A', closingBalance: 5000 }, { id: 'b', label: 'B', closingBalance: 0 }]).note)
  assert.ok(mods.agenda.validateAdminAgenda({ name: '<svg onload=1>', frequency: 'weekly', schedule: 'Jumat' }).name)
  assert.ok(mods.profile.validateAdminProfile({ name: 'Masjid', tagline: 'javascript:alert(1)' }).tagline)
  assert.ok(mods.profileContent.validateProfileContent('missions', { text: 'Misi <b>x</b>' }).text)
  assert.ok(mods.website.validateAdminWebsiteSettings({ address: 'Jl. <script>' }).address)
  assert.ok(mods.donation.validateAdminDonationSettings({ donationNote: 'data:text/html,x' }).donationNote)
  assert.ok(mods.receipt.validateReceipt({ type: 'pemasukan', payer: '<script>', purpose: 'Infaq', amount: '10000', method: 'Tunai', date: '20/09/2026' }).payer)
})
