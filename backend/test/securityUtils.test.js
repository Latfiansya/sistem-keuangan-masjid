import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { describe, it } from 'node:test'
import { createRateLimiter } from '../src/middlewares/rateLimiter.js'
import {
  ADMIN_SESSION_COOKIE,
  extractAdminToken,
  hashAccountPassword,
  parseCookies,
  signAdminToken,
  verifyAccountPassword,
  verifyAdminToken,
} from '../src/utils/adminAuth.js'
import { createHttpError } from '../src/utils/httpError.js'
import { detectImageMime } from '../src/utils/imageFile.js'
import {
  buildMapsUrlFromCoordinates,
  isValidGoogleMapsEmbedUrl,
  isValidGoogleMapsUrl,
  resolveGoogleMapsEmbedUrl,
} from '../src/utils/mapsLocation.js'
import { hashPassword, verifyScryptPassword } from '../src/utils/passwordHash.js'
import {
  REPORT_ACCESS_COOKIE,
  buildReportPasswordMarker,
  extractReportAccessToken,
  signReportAccessToken,
  verifyReportAccessToken,
} from '../src/utils/reportAccessToken.js'
import { hasControlChars } from '../src/utils/textValidation.js'

const TEST_SECRET = 'rahasia-unit-test-minimal-32-karakter-aman'

describe('Utilitas Keamanan, Validasi, Token, Lokasi Maps, dan Rate Limiter', () => {
  it('createHttpError membentuk objek Error dengan status, code, message, dan isAppError', () => {
    const err = createHttpError(409, 'CONFLICT', 'Data sudah ada.')
    assert.ok(err instanceof Error)
    assert.equal(err.status, 409)
    assert.equal(err.code, 'CONFLICT')
    assert.equal(err.message, 'Data sudah ada.')
    assert.equal(err.isAppError, true)
  })

  it('hasControlChars mendeteksi karakter kontrol ASCII/DEL dan mengizinkan tab/LF/CR hanya saat allowMultiline=true', () => {
    assert.equal(hasControlChars('Masjid Al-Hidayah'), false)
    assert.equal(hasControlChars('Baris 1\nBaris 2', false), true)
    assert.equal(hasControlChars('Baris 1\nBaris 2\r\n\tIndent', true), false)
    assert.equal(hasControlChars('Ada null\u0000byte', true), true)
    assert.equal(hasControlChars('Ada DEL\u007fchar', true), true)
    assert.equal(hasControlChars('Ada ESC\u001b[31m', false), true)
  })

  it('detectImageMime mengenali struktur valid PNG, JPEG, WebP serta menolak buffer pendek atau format asing', () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64')
    const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64')
    const gif = Buffer.from('GIF89a0000000000', 'ascii')

    assert.equal(detectImageMime(png), 'image/png')
    assert.equal(detectImageMime(jpeg), 'image/jpeg')
    assert.equal(detectImageMime(webp), 'image/webp')
    assert.equal(detectImageMime(gif), null)
    assert.equal(detectImageMime(Buffer.from([0x89, 0x50, 0x4e])), null)
    assert.equal(detectImageMime('bukan-buffer'), null)
  })

  it('hashPassword dan verifyScryptPassword memvalidasi input, salt acak, serta menolak hash rusak', () => {
    assert.throws(() => hashPassword(''), /string tidak kosong/)
    assert.throws(() => hashPassword(null), /string tidak kosong/)

    const hashA = hashPassword('SandiKuat#2026')
    const hashB = hashPassword('SandiKuat#2026')
    assert.notEqual(hashA, hashB)
    assert.equal(verifyScryptPassword('SandiKuat#2026', hashA), true)
    assert.equal(verifyScryptPassword('Salah#2026', hashA), false)

    assert.equal(verifyScryptPassword(12345, hashA), false)
    assert.equal(verifyScryptPassword('x', null), false)
    assert.equal(verifyScryptPassword('x', 'invalid-format'), false)
    assert.equal(verifyScryptPassword('x', 'bcrypt$salt$abcd'), false)
    assert.equal(verifyScryptPassword('x', 'scrypt$$abcd'), false)
    assert.equal(verifyScryptPassword('x', 'scrypt$salt$zzzz-bukan-hex'), false)
  })

  it('adminAuth memverifikasi bcrypt ($2b$/$2y$)/scrypt, menandatangani & memverifikasi JWT, serta memparsing cookie', async () => {
    const bcryptHash = await hashAccountPassword('RahasiaPengurus#1')
    assert.equal(await verifyAccountPassword('RahasiaPengurus#1', bcryptHash), true)
    assert.equal(await verifyAccountPassword('Salah', bcryptHash), false)

    // Normalisasi prefix PHP $2y$ -> $2b$
    const phpStyleHash = `$2y$${bcryptHash.slice(4)}`
    assert.equal(await verifyAccountPassword('RahasiaPengurus#1', phpStyleHash), true)

    // scrypt & kasus ditolak
    const scryptHash = hashPassword('SandiScrypt123')
    assert.equal(await verifyAccountPassword('SandiScrypt123', scryptHash), true)
    assert.equal(await verifyAccountPassword('x', '!'), false)
    assert.equal(await verifyAccountPassword('x', 'plain-text-hash'), false)
    assert.equal(await verifyAccountPassword(null, bcryptHash), false)

    // JWT sign & verify
    assert.throws(() => signAdminToken({ id: 1 }, 'terlalu-pendek'), /minimal 32 karakter/)
    const { token, expiresAt } = signAdminToken(
      { id: 7, name: 'Admin', email: 'admin@masjid.id', role: 'Admin' },
      TEST_SECRET,
      60_000
    )
    assert.ok(Date.parse(expiresAt) > Date.now())
    const verified = verifyAdminToken(token, TEST_SECRET)
    assert.equal(verified?.id, '7')
    assert.equal(verified?.name, 'Admin')
    assert.equal(verified?.email, 'admin@masjid.id')
    assert.equal(verified?.role, 'Admin')
    assert.equal(typeof verified?.jti, 'string')
    assert.ok(verified.jti.length > 0)
    assert.equal(typeof verified?.ver, 'string')
    assert.equal(typeof verified?.exp, 'number')

    // Token rusak, signature dimodifikasi, expired, TTL tidak valid, dan secret pendek
    const parts = token.split('.')
    assert.equal(verifyAdminToken(`${parts[0]}.${parts[1]}.signatureSalah`, TEST_SECRET), null)
    assert.equal(verifyAdminToken('hanya.duabagian', TEST_SECRET), null)
    assert.equal(verifyAdminToken(token, 'pendek'), null)
    assert.throws(() => signAdminToken({ id: 7, name: 'A', email: 'a@b.c', role: 'Admin' }, TEST_SECRET, -1000), /24 jam/)
    const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const expHeader = b64u({ alg: 'HS256', typ: 'JWT' })
    const expPayload = b64u({ sub: '7', name: 'A', email: 'a@b.c', role: 'Admin', jti: 'exp-1', exp: Math.floor(Date.now() / 1000) - 10 })
    const expSig = crypto.createHmac('sha256', TEST_SECRET).update(`${expHeader}.${expPayload}`).digest('base64url')
    assert.equal(verifyAdminToken(`${expHeader}.${expPayload}.${expSig}`, TEST_SECRET), null)

    // parseCookies & extractAdminToken (Bearer lebih diutamakan daripada cookie)
    assert.deepEqual(parseCookies('a=1; nama=Masjid%20Al-Hidayah; rusak=%E0%A4%A; tanpaSamaDengan; =kosong'), {
      a: '1',
      nama: 'Masjid Al-Hidayah',
      rusak: '%E0%A4%A',
    })
    assert.equal(
      extractAdminToken({ headers: { authorization: 'Bearer tok-bearer', cookie: `${ADMIN_SESSION_COOKIE}=tok-cookie` } }),
      'tok-bearer'
    )
    assert.equal(
      extractAdminToken({ headers: { cookie: `${ADMIN_SESSION_COOKIE}=tok-cookie` } }),
      'tok-cookie'
    )
  })

  it('reportAccessToken menandatangani, menggugurkan sesi saat hash sandi berubah, dan mengekstrak cookie', () => {
    assert.equal(buildReportPasswordMarker(''), '')
    assert.equal(buildReportPasswordMarker('hash-1').length, 16)
    assert.throws(() => signReportAccessToken('pendek'), /minimal 32 karakter/)

    const token = signReportAccessToken(TEST_SECRET, {
      ttlMs: 60_000,
      expectedPasswordHash: 'hash-lama',
    })
    assert.equal(verifyReportAccessToken(token, TEST_SECRET, { expectedPasswordHash: 'hash-lama' }), true)
    assert.equal(verifyReportAccessToken(token, TEST_SECRET, { expectedPasswordHash: 'hash-baru' }), false)

    const [h, p] = token.split('.')
    assert.equal(verifyReportAccessToken(`${h}.${p}.sigPalsu`, TEST_SECRET), false)
    assert.equal(verifyReportAccessToken('token-invalid', TEST_SECRET), false)
    const expiredToken = signReportAccessToken(TEST_SECRET, { ttlMs: -1000 })
    assert.equal(verifyReportAccessToken(expiredToken, TEST_SECRET), false)

    // Token admin (typ bukan report_access) tidak boleh lolos sebagai token akses laporan
    const adminTok = signAdminToken({ id: 1, name: 'A', email: 'a@b.c', role: 'Admin' }, TEST_SECRET).token
    assert.equal(verifyReportAccessToken(adminTok, TEST_SECRET), false)

    assert.equal(
      extractReportAccessToken({ headers: { cookie: `${REPORT_ACCESS_COOKIE}=sesi-laporan` } }),
      'sesi-laporan'
    )
    assert.equal(extractReportAccessToken({ headers: {} }), '')
  })

  it('mapsLocation memvalidasi URL Google Maps/embed, koordinat, dan menyusun fallback embed aman', () => {
    assert.equal(isValidGoogleMapsUrl('https://www.google.com/maps/place/Masjid+Al-Hidayah/@-7.8,110.3,17z'), true)
    assert.equal(isValidGoogleMapsUrl('https://maps.google.co.id/?q=-7.8,110.3'), true)
    assert.equal(isValidGoogleMapsUrl('https://maps.app.goo.gl/abc123'), true)
    assert.equal(isValidGoogleMapsUrl('https://goo.gl/maps/xyz789'), true)

    // Tolak skema tidak aman, kredensial, port, spasi, domain asing, dan shortlink kosong
    assert.equal(isValidGoogleMapsUrl('http://www.google.com/maps'), false)
    assert.equal(isValidGoogleMapsUrl('https://user:pass@www.google.com/maps'), false)
    assert.equal(isValidGoogleMapsUrl('https://www.google.com:8443/maps'), false)
    assert.equal(isValidGoogleMapsUrl('https://evil.example/maps'), false)
    assert.equal(isValidGoogleMapsUrl('https://maps.app.goo.gl/'), false)
    assert.equal(isValidGoogleMapsUrl('bukan url'), false)
    assert.equal(isValidGoogleMapsUrl(null), false)

    assert.equal(isValidGoogleMapsEmbedUrl('https://www.google.com/maps/embed?pb=!1m18'), true)
    assert.equal(isValidGoogleMapsEmbedUrl('https://maps.google.com/maps?q=Masjid&output=embed'), true)
    assert.equal(isValidGoogleMapsEmbedUrl('https://maps.app.goo.gl/abc123'), false)

    assert.equal(
      buildMapsUrlFromCoordinates(-7.81, 110.32),
      'https://www.google.com/maps/search/?api=1&query=-7.81%2C110.32'
    )
    assert.equal(buildMapsUrlFromCoordinates(95, 110.32), '')
    assert.equal(buildMapsUrlFromCoordinates(-7.81, 190), '')
    assert.equal(buildMapsUrlFromCoordinates('', 110.32), '')
    assert.equal(buildMapsUrlFromCoordinates('NaN', 110.32), '')

    // resolveGoogleMapsEmbedUrl: langsung embed, dari @lat,lng, dari /maps/place/, dari koordinat, dari fallback label, dan null
    const directEmbed = 'https://www.google.com/maps/embed?pb=abc'
    assert.equal(resolveGoogleMapsEmbedUrl({ url: directEmbed }), directEmbed)
    assert.match(
      resolveGoogleMapsEmbedUrl({ url: 'https://www.google.com/maps/@-7.8123,110.3456,17z' }),
      /q=-7\.8123%2C110\.3456&.*output=embed/
    )
    assert.match(
      resolveGoogleMapsEmbedUrl({ url: 'https://www.google.com/maps/place/Masjid+Al-Hidayah' }),
      /q=Masjid%20Al-Hidayah&.*output=embed/
    )
    assert.match(
      resolveGoogleMapsEmbedUrl({ url: 'https://maps.app.goo.gl/abc123', label: 'Masjid Al-Hidayah', address: 'Sorolaten' }),
      /Masjid%20Al-Hidayah%2C%20Sorolaten/
    )
    assert.match(
      resolveGoogleMapsEmbedUrl({ latitude: -7.81, longitude: 110.32 }),
      /q=-7\.81%2C110\.32/
    )
    assert.equal(resolveGoogleMapsEmbedUrl({ url: 'https://evil.example', address: 'Sorolaten' }), null)
  })

  it('createRateLimiter membatasi percobaan (429 + Retry-After), mereset setelah window, dan membersihkan entry kadaluarsa', async () => {
    const limiter = createRateLimiter({ windowMs: 30, maxAttempts: 2 })
    const headers = {}
    const res = {
      set(name, value) {
        headers[name] = value
      },
    }

    const callForIp = (ip) => {
      let receivedErr = null
      limiter({ ip }, res, (err) => {
        receivedErr = err || null
      })
      return receivedErr
    }

    assert.equal(callForIp('10.0.0.1'), null)
    assert.equal(callForIp('10.0.0.1'), null)
    const blocked = callForIp('10.0.0.1')
    assert.equal(blocked?.status, 429)
    assert.equal(blocked?.code, 'TOO_MANY_REQUESTS')
    assert.ok(Number(headers['Retry-After']) >= 1)

    // Tunggu windowMs selesai lalu pastikan kuota kembali normal
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(callForIp('10.0.0.1'), null)

    // Uji jalur pembersihan map ketika ukuran > 5000 entry kadaluarsa
    const bigLimiter = createRateLimiter({ windowMs: 1, maxAttempts: 5 })
    for (let i = 0; i < 5002; i += 1) {
      bigLimiter({ ip: `192.0.2.${i}` }, res, () => {})
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
    let cleanErr = null
    bigLimiter({ ip: '198.51.100.1' }, res, (err) => {
      cleanErr = err || null
    })
    assert.equal(cleanErr, null)
  })
})
