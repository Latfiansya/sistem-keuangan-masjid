import { createHttpError } from './httpError.js'

export const ALLOWED_CATEGORY_COLORS = [
  'red',
  'orange',
  'gold',
  'yellow',
  'lime',
  'green',
  'blue',
  'teal',
  'purple',
]

const CORE_CATEGORY_ID_TO_SLUG = new Map([
  [1, 'mosque'],
  [2, 'maintenance'],
  [3, 'friday'],
])

const CORE_SLUG_TO_CATEGORY_ID = new Map([
  ['mosque', 1],
  ['maintenance', 2],
  ['friday', 3],
])

const CORE_CATEGORY_COLORS = new Map([
  [1, 'green'],
  [2, 'orange'],
  [3, 'blue'],
])

export function mapCategoryApiId(dbId) {
  const numericId = Number(dbId)
  return CORE_CATEGORY_ID_TO_SLUG.get(numericId) ?? String(dbId)
}

export function resolveCategoryDbId(apiId) {
  if (typeof apiId === 'number') {
    return Number.isSafeInteger(apiId) && apiId > 0 ? apiId : null
  }
  if (typeof apiId !== 'string') return null
  const trimmed = apiId.trim()
  if (CORE_SLUG_TO_CATEGORY_ID.has(trimmed)) {
    return CORE_SLUG_TO_CATEGORY_ID.get(trimmed)
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

export function normalizeCategoryColor(value) {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase()
  return ALLOWED_CATEGORY_COLORS.includes(normalized) ? normalized : null
}

export function resolveCategoryColor(dbId, namaKategori = '', storedColor = null) {
  const normalizedStored = normalizeCategoryColor(storedColor)
  if (normalizedStored) {
    return normalizedStored
  }
  const numericId = Number(dbId)
  if (CORE_CATEGORY_COLORS.has(numericId)) {
    return CORE_CATEGORY_COLORS.get(numericId)
  }
  const lower = String(namaKategori).toLowerCase()
  if (lower.includes('kas masjid')) return 'green'
  if (lower.includes('pembangunan') || lower.includes('pemeliharaan')) return 'orange'
  if (lower.includes('jum')) return 'blue'
  const index = Math.abs((Number.isFinite(numericId) ? numericId : 1) - 1) % ALLOWED_CATEGORY_COLORS.length
  return ALLOWED_CATEGORY_COLORS[index]
}

export function toRupiahInteger(value, fieldLabel = 'Nominal') {
  const parsed = Math.round(Number(value ?? 0))
  if (!Number.isSafeInteger(parsed)) {
    throw createHttpError(500, 'INTERNAL_SERVER_ERROR', `${fieldLabel} melebihi batas integer aman.`)
  }
  return parsed
}

// Menentukan ID pelaku audit dari akun pengurus aktif pertama di MariaDB (dipakai bila auditUserId belum diberikan).
export async function resolveAuditPenggunaId(db) {
  const [activeRows] = await db.query(
    `SELECT id FROM m_pengguna WHERE status = 'Aktif' ORDER BY id ASC LIMIT 1`
  )
  if (activeRows[0]?.id) return Number(activeRows[0].id)

  const [fallbackRows] = await db.query(`SELECT id FROM m_pengguna ORDER BY id ASC LIMIT 1`)
  if (fallbackRows[0]?.id) return Number(fallbackRows[0].id)

  throw createHttpError(
    503,
    'SERVICE_UNAVAILABLE',
    'Akun pencatat pada m_pengguna belum tersedia di database.'
  )
}

// Memetakan error driver MariaDB/MySQL (mysql2) ke HttpError.
export function mapDbErrorToHttpError(error) {
  if (error?.isAppError) return error

  const errno = error?.errno
  const sqlState = error?.sqlState
  const rawMessage =
    typeof error?.sqlMessage === 'string' && error.sqlMessage
      ? error.sqlMessage
      : typeof error?.message === 'string'
        ? error.message
        : ''

  // Error dari SIGNAL SQLSTATE pada trigger MariaDB (errno 1644).
  if (errno === 1644) {
    if (sqlState === '23514') {
      const msg = rawMessage.includes('Saldo kategori dana')
        ? rawMessage
        : 'Data melanggar batasan aturan database.'
      return createHttpError(400, 'BAD_REQUEST', msg)
    }
    if (sqlState === '23001') {
      return createHttpError(400, 'BAD_REQUEST', 'Operasi ditolak karena aturan integritas data.')
    }
    if (sqlState === '23502') {
      return createHttpError(400, 'BAD_REQUEST', rawMessage || 'Identitas pelaku aktivitas wajib tersedia.')
    }
  }

  // Pelanggaran CHECK constraint MariaDB (errno 4025).
  if (errno === 4025) {
    const msg = rawMessage.includes('Saldo kategori dana')
      ? rawMessage
      : 'Data melanggar batasan aturan database.'
    return createHttpError(400, 'BAD_REQUEST', msg)
  }

  // Pelanggaran unique constraint (MariaDB errno 1062 / ER_DUP_ENTRY).
  if (errno === 1062 || error?.code === 'ER_DUP_ENTRY') {
    return createHttpError(400, 'BAD_REQUEST', 'Data dengan nilai unik tersebut sudah terdaftar.')
  }

  // Pelanggaran foreign key (MariaDB errno 1451 parent masih dipakai, 1452 referensi tidak ditemukan).
  if (
    errno === 1451 ||
    errno === 1452 ||
    error?.code === 'ER_ROW_IS_REFERENCED_2' ||
    error?.code === 'ER_NO_REFERENCED_ROW_2'
  ) {
    return createHttpError(400, 'BAD_REQUEST', 'Data masih berelasi atau referensi tidak ditemukan.')
  }

  return error
}
