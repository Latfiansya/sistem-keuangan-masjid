import { DEFAULT_ADMIN_TOKEN_TTL_MS, MAX_ADMIN_TOKEN_TTL_MS } from '../utils/adminAuth.js'
import { hashPassword } from '../utils/passwordHash.js'

const HASH_PATTERN = /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/i
const VALID_SSL_MODES = new Set(['disable', 'prefer', 'require', 'no-verify', 'verify-ca', 'verify-full'])

export function parseTrustProxy(rawValue, nodeEnv = 'development') {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return nodeEnv === 'production' ? 1 : false
  }
  const trimmed = String(rawValue).trim()
  const lower = trimmed.toLowerCase()
  if (lower === 'false' || lower === '0') return false
  if (lower === 'true') return true
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed)
    if (!Number.isInteger(hops) || hops < 1) {
      throw new Error('TRUST_PROXY harus bernilai false, true, angka hop positif, atau preset/subnet yang valid.')
    }
    return hops
  }
  return trimmed
}

export function normalizeBasePath(value) {
  const raw = (value ?? '/api').trim()
  if (!raw || raw === '/') return ''
  const withLeadingSlash = raw.startsWith('/') ? raw : `/${raw}`
  return withLeadingSlash.replace(/\/+$/, '')
}

function parsePositiveInteger(rawValue, defaultValue, label) {
  const value = Number(rawValue ?? defaultValue)
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} harus berupa bilangan bulat positif.`)
  }
  return value
}

function parseCorsOrigins(rawValue) {
  const value = rawValue ?? 'http://localhost:5173,http://127.0.0.1:5173'
  return Object.freeze(
    String(value)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  )
}

function parseDatabaseConfig(source) {
  const rawUrl = source.DATABASE_URL?.trim() || ''
  let parsedUrl = null

  if (rawUrl) {
    try {
      parsedUrl = new URL(rawUrl)
    } catch {
      throw new Error('DATABASE_URL harus berupa URL koneksi MariaDB/MySQL yang valid.')
    }
    if (!['mysql:', 'mariadb:'].includes(parsedUrl.protocol)) {
      throw new Error('DATABASE_URL harus menggunakan skema mysql:// atau mariadb://.')
    }
  }

  const rawPort = source.DB_PORT ?? (parsedUrl?.port || undefined)
  const dbPort = parsePositiveInteger(rawPort, 3306, 'DB_PORT')
  if (dbPort > 65535) {
    throw new Error('DB_PORT harus berupa bilangan bulat antara 1 dan 65535.')
  }

  const rawConnectionLimit = source.DB_CONNECTION_LIMIT?.trim()
  const connectionLimit = parsePositiveInteger(
    rawConnectionLimit || undefined,
    6,
    'DB_CONNECTION_LIMIT'
  )
  if (connectionLimit > 50) {
    throw new Error('DB_CONNECTION_LIMIT harus berupa bilangan bulat antara 1 dan 50.')
  }

  const urlDatabase = parsedUrl ? parsedUrl.pathname.replace(/^\/+/, '') : ''

  const sslmode = (source.DB_SSLMODE?.trim() || parsedUrl?.searchParams.get('sslmode')?.trim() || 'disable').toLowerCase()
  if (!VALID_SSL_MODES.has(sslmode)) {
    throw new Error('DB_SSLMODE harus bernilai disable, prefer, require, no-verify, verify-ca, atau verify-full.')
  }

  const user =
    source.DB_USER?.trim() ||
    source.DB_USERNAME?.trim() ||
    (parsedUrl ? decodeURIComponent(parsedUrl.username) : 'root')

  return Object.freeze({
    url: rawUrl,
    connection: source.DB_CONNECTION?.trim() || 'mysql',
    host: source.DB_HOST?.trim() || parsedUrl?.hostname || '127.0.0.1',
    port: dbPort,
    database: source.DB_NAME?.trim() || source.DB_DATABASE?.trim() || urlDatabase || 'keu_masjid',
    user,
    password: source.DB_PASSWORD ?? (parsedUrl ? decodeURIComponent(parsedUrl.password) : ''),
    connectionLimit,
    sslmode,
  })
}

// Membaca konfigurasi runtime backend dari environment agar tidak hardcoded di route/app.
export function loadEnv(source = process.env) {
  const port = Number(source.PORT ?? 3000)
  const host = source.HOST?.trim() || '127.0.0.1'
  const nodeEnv = source.NODE_ENV?.trim() || 'development'
  const apiBasePath = normalizeBasePath(source.API_BASE_PATH)
  const jsonLimit = source.JSON_BODY_LIMIT?.trim() || '10kb'
  const rateLimitWindowMs = parsePositiveInteger(source.RATE_LIMIT_WINDOW_MS, 60_000, 'RATE_LIMIT_WINDOW_MS')
  const rateLimitMax = parsePositiveInteger(source.RATE_LIMIT_MAX, 10, 'RATE_LIMIT_MAX')

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT harus berupa bilangan bulat antara 1 dan 65535.')
  }

  let reportPasswordHash = source.REPORT_SHARED_PASSWORD_HASH?.trim() || ''
  if (reportPasswordHash && !HASH_PATTERN.test(reportPasswordHash)) {
    throw new Error('REPORT_SHARED_PASSWORD_HASH harus berformat scrypt$<salt>$<hash>.')
  }

  const rawDevPassword = source.REPORT_SHARED_PASSWORD
  if (!reportPasswordHash && typeof rawDevPassword === 'string' && rawDevPassword.trim()) {
    if (nodeEnv === 'production') {
      throw new Error('Di lingkungan production, gunakan REPORT_SHARED_PASSWORD_HASH dan jangan menyimpan sandi plaintext.')
    }
    reportPasswordHash = hashPassword(rawDevPassword)
  }

  const corsOrigins = parseCorsOrigins(source.CORS_ORIGIN)
  const trustProxy = parseTrustProxy(source.TRUST_PROXY, nodeEnv)
  const adminAuthRequired =
    nodeEnv === 'production' || source.ADMIN_AUTH_REQUIRED?.trim().toLowerCase() === 'true'
  const authSecret = source.AUTH_SECRET?.trim() || ''
  const authTokenTtlMs = parsePositiveInteger(
    source.AUTH_TOKEN_TTL_MS,
    DEFAULT_ADMIN_TOKEN_TTL_MS,
    'AUTH_TOKEN_TTL_MS'
  )
  if (authTokenTtlMs > MAX_ADMIN_TOKEN_TTL_MS) {
    throw new Error(`AUTH_TOKEN_TTL_MS tidak boleh melebihi ${MAX_ADMIN_TOKEN_TTL_MS} ms (24 jam).`)
  }

  if (adminAuthRequired && authSecret.length < 32) {
    throw new Error('AUTH_SECRET wajib diisi minimal 32 karakter saat ADMIN_AUTH_REQUIRED aktif.')
  }

  const db = parseDatabaseConfig(source)

  return Object.freeze({
    port,
    host,
    nodeEnv,
    apiBasePath,
    jsonLimit,
    rateLimitWindowMs,
    rateLimitMax,
    reportPasswordHash,
    corsOrigins,
    trustProxy,
    adminAuthRequired,
    authSecret,
    authTokenTtlMs,
    db,
  })
}
