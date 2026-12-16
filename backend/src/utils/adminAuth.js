import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { verifyScryptPassword } from './passwordHash.js'

export const ADMIN_SESSION_COOKIE = 'masjid_admin_session'
export const DEFAULT_ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000
export const MAX_ADMIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4)
  return Buffer.from(padded, 'base64').toString('utf8')
}

export function assertValidAdminTokenTtl(ttlMs) {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > MAX_ADMIN_TOKEN_TTL_MS) {
    throw new Error(`Masa berlaku sesi admin harus antara 1 ms hingga ${MAX_ADMIN_TOKEN_TTL_MS} ms (24 jam).`)
  }
  return ttlMs
}

// Penanda versi sesi singkat berbasis HMAC(passwordHash + role) agar ubah password/role
// langsung menggugurkan token lama tanpa perubahan DDL database.
export function buildAdminSessionVersion(passwordHash, role, secret) {
  if (!secret || secret.length < 32) return ''
  return crypto
    .createHmac('sha256', secret)
    .update(`${String(passwordHash ?? '')}|${String(role ?? '')}`)
    .digest('hex')
    .slice(0, 24)
}

export function isMatchingSessionVersion(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string' || !actual || !expected) {
    return false
  }
  const actualBuf = Buffer.from(actual, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)
}

// Penyimpanan daftar jti token yang telah direvokasi (logout) di memori dengan pembersihan otomatis.
export function createTokenRevocationStore({ maxEntries = 10_000 } = {}) {
  const revoked = new Map()

  function prune(now = Date.now()) {
    for (const [jti, expiresAtMs] of revoked.entries()) {
      if (expiresAtMs <= now) revoked.delete(jti)
    }
    while (revoked.size > maxEntries) {
      const oldestKey = revoked.keys().next().value
      if (oldestKey === undefined) break
      revoked.delete(oldestKey)
    }
  }

  return {
    revoke(jti, expiresAtMs) {
      if (typeof jti !== 'string' || !jti || !Number.isFinite(expiresAtMs)) return
      const now = Date.now()
      if (expiresAtMs <= now) return
      if (revoked.size >= 1000) prune(now)
      revoked.set(jti, expiresAtMs)
      if (revoked.size > maxEntries) prune(now)
    },

    isRevoked(jti) {
      if (typeof jti !== 'string' || !jti) return false
      const expiresAtMs = revoked.get(jti)
      if (expiresAtMs === undefined) return false
      if (expiresAtMs <= Date.now()) {
        revoked.delete(jti)
        return false
      }
      return true
    },

    prune,

    size() {
      return revoked.size
    },
  }
}

// Meng-hash password akun baru atau perubahan password dengan bcrypt cost 12.
export async function hashAccountPassword(plainPassword) {
  return bcrypt.hash(plainPassword, 12)
}

// Memverifikasi password akun pengurus terhadap hash bcrypt ($2a$/$2b$/$2y$) maupun scrypt$.
export async function verifyAccountPassword(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || typeof storedHash !== 'string' || !storedHash || storedHash === '!') {
    return false
  }
  if (storedHash.startsWith('scrypt$')) {
    return verifyScryptPassword(plainPassword, storedHash)
  }
  if (/^\$2[aby]\$\d{2}\$/.test(storedHash)) {
    const normalizedHash = storedHash.startsWith('$2y$')
      ? `$2b$${storedHash.slice(4)}`
      : storedHash
    return bcrypt.compare(plainPassword, normalizedHash)
  }
  return false
}

export function signAdminToken(
  user,
  secret,
  ttlMs = DEFAULT_ADMIN_TOKEN_TTL_MS,
  { passwordHash = '' } = {}
) {
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_SECRET minimal 32 karakter diperlukan untuk menandatangani token.')
  }
  assertValidAdminTokenTtl(ttlMs)

  const now = Date.now()
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = toBase64Url(
    JSON.stringify({
      sub: String(user.id),
      name: user.name,
      email: user.email,
      role: user.role,
      jti: crypto.randomUUID(),
      ver: buildAdminSessionVersion(passwordHash, user.role, secret),
      iat: Math.floor(now / 1000),
      exp: Math.floor((now + ttlMs) / 1000),
    })
  )
  const signingInput = `${header}.${payload}`
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')

  return {
    token: `${signingInput}.${signature}`,
    expiresAt: new Date(now + ttlMs).toISOString(),
  }
}

export function verifyAdminToken(token, secret) {
  if (typeof token !== 'string' || !secret || secret.length < 32) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [header, payload, signature] = parts
  const signingInput = `${header}.${payload}`
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')

  const sigBuf = Buffer.from(signature, 'utf8')
  const expBuf = Buffer.from(expectedSig, 'utf8')
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const parsedHeader = JSON.parse(fromBase64Url(header))
    if (parsedHeader?.alg !== 'HS256' || parsedHeader?.typ !== 'JWT') return null

    const parsed = JSON.parse(fromBase64Url(payload))
    if (!parsed?.sub || typeof parsed.exp !== 'number') return null
    if (parsed.exp * 1000 <= Date.now()) return null
    if (typeof parsed.jti !== 'string' || !parsed.jti) return null

    return {
      id: parsed.sub,
      name: parsed.name,
      email: parsed.email,
      role: parsed.role,
      jti: parsed.jti,
      ver: typeof parsed.ver === 'string' ? parsed.ver : '',
      exp: parsed.exp,
    }
  } catch {
    return null
  }
}

export function parseCookies(cookieHeader = '') {
  const result = {}
  if (typeof cookieHeader !== 'string' || !cookieHeader) return result
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=')
    if (eqIndex <= 0) continue
    const key = part.slice(0, eqIndex).trim()
    const val = part.slice(eqIndex + 1).trim()
    if (key) {
      try {
        result[key] = decodeURIComponent(val)
      } catch {
        result[key] = val
      }
    }
  }
  return result
}

export function extractAdminToken(req) {
  const authHeader = req.headers?.authorization
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim()
  }
  const cookies = parseCookies(req.headers?.cookie)
  return cookies[ADMIN_SESSION_COOKIE] || ''
}
