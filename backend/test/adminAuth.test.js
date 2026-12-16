import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { createTestRepositories } from './helpers/testRepositories.js'

function extractSessionCookie(res) {
  const setCookie = res.headers.get('set-cookie') || ''
  return setCookie.split(';')[0]
}

describe('Keamanan HTTP, CORS, dan autentikasi sesi admin (/api/admin)', () => {
  let server
  let baseUrl
  let capturedAuditIds = []

  before(async () => {
    const repositories = createTestRepositories()
    const originalInsertCategory = repositories.adminFinanceRepository.insertCategory
    repositories.adminFinanceRepository.insertCategory = async (input, auditUserId = null) => {
      capturedAuditIds.push(auditUserId)
      return originalInsertCategory(input)
    }

    const app = createApp({
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      adminAuthRequired: true,
      authSecret: 'rahasia-pengujian-autentikasi-admin-minimal-32',
      corsOrigins: ['http://localhost:5173'],
      repositories,
    })

    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}/api`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('menyertakan header keamanan dasar dan CORS sesuai origin yang diizinkan', async () => {
    const preflightAllowed = await fetch(`${baseUrl}/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    })
    assert.equal(preflightAllowed.status, 204)
    assert.equal(preflightAllowed.headers.get('access-control-allow-origin'), 'http://localhost:5173')
    assert.equal(preflightAllowed.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(preflightAllowed.headers.get('x-frame-options'), 'DENY')

    const blockedOrigin = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://evil.example' },
    })
    assert.equal(blockedOrigin.status, 200)
    assert.equal(blockedOrigin.headers.get('access-control-allow-origin'), null)
  })

  it('menolak akses admin tanpa token ketika adminAuthRequired aktif', async () => {
    const dashRes = await fetch(`${baseUrl}/admin/dashboard`)
    assert.equal(dashRes.status, 401)

    const meRes = await fetch(`${baseUrl}/admin/auth/me`)
    assert.equal(meRes.status, 401)
  })

  it('menangani password salah (401), akun nonaktif (403), login valid (200), /auth/me, dan auditUserId', async () => {
    const wrongPassRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'superadmin@masjid.id', password: 'salah' }),
    })
    assert.equal(wrongPassRes.status, 401)

    const inactiveRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'budi@masjid.id', password: 'password123' }),
    })
    assert.equal(inactiveRes.status, 403)

    const loginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ahmad@masjid.id', password: 'password123' }),
    })
    assert.equal(loginRes.status, 200)

    const setCookie = loginRes.headers.get('set-cookie') || ''
    assert.match(setCookie, /masjid_admin_session=/)
    assert.match(setCookie, /HttpOnly/i)
    assert.match(setCookie, /SameSite=Lax/i)

    const { data } = await loginRes.json()
    assert.equal(Object.hasOwn(data, 'token'), false)
    assert.equal(typeof data.expiresAt, 'string')
    assert.equal(data.user.id, '2')
    assert.equal(data.user.email, 'ahmad@masjid.id')

    const cookiePair = setCookie.split(';')[0]
    const sessionToken = cookiePair.slice('masjid_admin_session='.length)
    const meWithBearer = await fetch(`${baseUrl}/admin/auth/me`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
    assert.equal(meWithBearer.status, 200)
    assert.equal((await meWithBearer.json()).data.user.id, '2')

    const meWithCookie = await fetch(`${baseUrl}/admin/auth/me`, {
      headers: { Cookie: cookiePair },
    })
    assert.equal(meWithCookie.status, 200)

    capturedAuditIds = []
    const createCatRes = await fetch(`${baseUrl}/admin/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
      },
      body: JSON.stringify({ label: 'Dana Uji Auth', color: 'teal' }),
    })
    assert.equal(createCatRes.status, 201)
    assert.deepEqual(capturedAuditIds, ['2'])
  })

  it('membatasi pengelolaan akun hanya untuk Super Admin, mengizinkan Admin mengatur kode akses laporan, serta mencegah nonaktifkan diri sendiri', async () => {
    // Login sebagai Admin biasa (ahmad@masjid.id, role: 'Admin')
    const adminLoginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ahmad@masjid.id', password: 'password123' }),
    })
    assert.equal(adminLoginRes.status, 200)
    const adminCookie = extractSessionCookie(adminLoginRes)

    const adminDashboardRes = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Cookie: adminCookie },
    })
    assert.equal(adminDashboardRes.status, 200)
    const adminDashboardBody = await adminDashboardRes.json()
    assert.equal(adminDashboardBody.data.account.role, 'Admin')
    assert.equal(adminDashboardBody.data.account.email, 'ahmad@masjid.id')

    const forbiddenListAccountsRes = await fetch(`${baseUrl}/admin/accounts`, {
      headers: { Cookie: adminCookie },
    })
    assert.equal(forbiddenListAccountsRes.status, 403)

    const forbiddenAccountRes = await fetch(`${baseUrl}/admin/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Akun Ditolak', email: 'tolak@masjid.id', password: 'Password123!' }),
    })
    assert.equal(forbiddenAccountRes.status, 403)

    const adminGetReportAccessRes = await fetch(`${baseUrl}/admin/report-access`, {
      headers: { Cookie: adminCookie },
    })
    assert.equal(adminGetReportAccessRes.status, 200)

    const adminUpdateReportAccessRes = await fetch(`${baseUrl}/admin/report-access`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ code: 'kode-admin-123' }),
    })
    assert.equal(adminUpdateReportAccessRes.status, 200)

    // Login sebagai Super Admin (superadmin@masjid.id)
    const superLoginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'superadmin@masjid.id', password: 'password123' }),
    })
    assert.equal(superLoginRes.status, 200)
    const superCookie = extractSessionCookie(superLoginRes)
    const superBody = await superLoginRes.json()
    assert.equal(Object.hasOwn(superBody.data, 'token'), false)

    // Tidak boleh menonaktifkan atau menghapus akun diri sendiri
    const selfDisableRes = await fetch(`${baseUrl}/admin/accounts/${superBody.data.user.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: superCookie },
      body: JSON.stringify({ active: false }),
    })
    assert.equal(selfDisableRes.status, 400)

    // Super Admin membuat akun baru lalu akun baru langsung bisa login
    const createAccountRes = await fetch(`${baseUrl}/admin/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: superCookie },
      body: JSON.stringify({
        name: 'Sekretaris Baru',
        email: 'sekretaris@masjid.id',
        password: 'SekretarisPass1!',
        role: 'Admin',
      }),
    })
    assert.equal(createAccountRes.status, 201)

    const newLoginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sekretaris@masjid.id', password: 'SekretarisPass1!' }),
    })
    assert.equal(newLoginRes.status, 200)
  })

  it('langsung menggugurkan sesi lama saat role berubah (401), menolak akun nonaktif (403), dan akun terhapus (401)', async () => {
    const superLoginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'superadmin@masjid.id', password: 'password123' }),
    })
    assert.equal(superLoginRes.status, 200)
    const superCookie = extractSessionCookie(superLoginRes)

    // Buat akun Super Admin sementara untuk diuji pencabutan sesi langsung.
    const createRes = await fetch(`${baseUrl}/admin/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: superCookie },
      body: JSON.stringify({
        name: 'Pengurus Uji Revokasi',
        email: 'revokasi@masjid.id',
        password: 'RevokasiPass1!',
        role: 'Super Admin',
      }),
    })
    assert.equal(createRes.status, 201)
    const createdAccount = (await createRes.json()).data

    const userLoginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'revokasi@masjid.id', password: 'RevokasiPass1!' }),
    })
    assert.equal(userLoginRes.status, 200)
    const userCookie = extractSessionCookie(userLoginRes)
    assert.match(userCookie, /^masjid_admin_session=/)

    // Awalnya sebagai Super Admin dapat mengakses /api/admin/accounts.
    const initialAccountsRes = await fetch(`${baseUrl}/admin/accounts`, {
      headers: { Cookie: userCookie },
    })
    assert.equal(initialAccountsRes.status, 200)

    // 1) Turunkan role menjadi Admin -> klaim ver berubah sehingga sesi lama langsung gugur (401).
    const demoteRes = await fetch(`${baseUrl}/admin/accounts/${createdAccount.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: superCookie },
      body: JSON.stringify({
        name: 'Pengurus Uji Revokasi',
        email: 'revokasi@masjid.id',
        role: 'Admin',
        active: true,
      }),
    })
    assert.equal(demoteRes.status, 200)

    const demotedOldAccountsRes = await fetch(`${baseUrl}/admin/accounts`, {
      headers: { Cookie: userCookie },
    })
    assert.equal(demotedOldAccountsRes.status, 401)

    const demotedOldMeRes = await fetch(`${baseUrl}/admin/auth/me`, {
      headers: { Cookie: userCookie },
    })
    assert.equal(demotedOldMeRes.status, 401)

    // Login ulang sebagai Admin -> /auth/me 200 dengan role Admin, /accounts 403.
    const reloginRes = await fetch(`${baseUrl}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'revokasi@masjid.id', password: 'RevokasiPass1!' }),
    })
    assert.equal(reloginRes.status, 200)
    const newUserCookie = extractSessionCookie(reloginRes)

    const reloginMeRes = await fetch(`${baseUrl}/admin/auth/me`, {
      headers: { Cookie: newUserCookie },
    })
    assert.equal(reloginMeRes.status, 200)
    assert.equal((await reloginMeRes.json()).data.user.role, 'Admin')

    const reloginAccountsRes = await fetch(`${baseUrl}/admin/accounts`, {
      headers: { Cookie: newUserCookie },
    })
    assert.equal(reloginAccountsRes.status, 403)

    // 2) Nonaktifkan akun -> cookie sesi baru langsung ditolak (403) pada semua endpoint admin.
    const disableRes = await fetch(`${baseUrl}/admin/accounts/${createdAccount.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: superCookie },
      body: JSON.stringify({ active: false }),
    })
    assert.equal(disableRes.status, 200)

    const disabledDashRes = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Cookie: newUserCookie },
    })
    assert.equal(disabledDashRes.status, 403)

    const disabledMeRes = await fetch(`${baseUrl}/admin/auth/me`, {
      headers: { Cookie: newUserCookie },
    })
    assert.equal(disabledMeRes.status, 403)

    // 3) Hapus akun -> cookie sesi langsung ditolak (401).
    const deleteRes = await fetch(`${baseUrl}/admin/accounts/${createdAccount.id}`, {
      method: 'DELETE',
      headers: { Cookie: superCookie },
    })
    assert.equal(deleteRes.status, 200)

    const deletedDashRes = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Cookie: newUserCookie },
    })
    assert.equal(deletedDashRes.status, 401)
  })

  it('mengembalikan 503 bila AUTH_SECRET belum dikonfigurasi saat login', async () => {
    const appNoSecret = createApp({
      authSecret: '',
      adminAuthRequired: false,
      repositories: createTestRepositories(),
    })
    const localServer = appNoSecret.listen(0, '127.0.0.1')
    await new Promise((resolve) => localServer.once('listening', resolve))
    try {
      const url = `http://127.0.0.1:${localServer.address().port}/api/admin/auth/login`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'superadmin@masjid.id', password: 'password123' }),
      })
      assert.equal(res.status, 503)
    } finally {
      await new Promise((resolve, reject) => {
        localServer.close((err) => (err ? reject(err) : resolve()))
      })
    }
  })
})
