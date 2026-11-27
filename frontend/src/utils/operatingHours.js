export const OPERATING_DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad']

const DAY_INDEX = new Map(OPERATING_DAYS.map((day, index) => [day.toLowerCase(), index]))
DAY_INDEX.set('minggu', 6)

const TIME_SLOTS = Array.from({ length: 48 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, '0')
  const minute = index % 2 === 0 ? '00' : '30'
  return `${hour}.${minute}`
})

export const OPERATING_TIME_OPTIONS = Object.freeze(TIME_SLOTS)

// Normalisasi string jam ke format baku HH.MM (mendukung HH:MM maupun HH.MM).
export function normalizeTimeString(raw) {
  const match = /^(\d{1,2})[.:](\d{2})$/.exec(String(raw ?? '').trim())
  if (!match) return ''
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return ''
  }
  return `${String(hour).padStart(2, '0')}.${String(minute).padStart(2, '0')}`
}

export function timeToMinutes(timeStr) {
  const normalized = normalizeTimeString(timeStr)
  if (!normalized) return null
  const [hour, minute] = normalized.split('.').map(Number)
  return hour * 60 + minute
}

export function normalizeOperatingDays(days = []) {
  if (!Array.isArray(days)) return []
  const indices = new Set()
  for (const raw of days) {
    const idx = DAY_INDEX.get(String(raw ?? '').trim().toLowerCase())
    if (idx !== undefined) indices.add(idx)
  }
  return [...indices].sort((a, b) => a - b).map((idx) => OPERATING_DAYS[idx])
}

// Memformat pilihan hari operasional sesuai aturan baku UI.
export function formatOperatingDays(days = []) {
  const sorted = normalizeOperatingDays(days)
  if (sorted.length === 0) return ''
  if (sorted.length === OPERATING_DAYS.length) return 'Setiap hari'
  if (sorted.length === 1) return sorted[0]

  const indices = sorted.map((day) => OPERATING_DAYS.indexOf(day))
  const isContiguous = indices[indices.length - 1] - indices[0] + 1 === indices.length
  if (isContiguous) {
    return `${sorted[0]} – ${sorted[sorted.length - 1]}`
  }
  return sorted.join(', ')
}

export function formatOperatingHours({ days = [], openTime = '', closeTime = '' } = {}) {
  const dayLabel = formatOperatingDays(days)
  const open = normalizeTimeString(openTime)
  const close = normalizeTimeString(closeTime)
  if (!dayLabel || !open || !close) return ''
  return `${dayLabel} | ${open} – ${close} WIB`
}

function parseDaysText(rawDays) {
  const text = String(rawDays ?? '').trim()
  if (!text) return []
  if (/^setiap\s+hari$/i.test(text)) return [...OPERATING_DAYS]

  const rangeMatch = /^([a-z]+)\s*(?:–|-|s\/?d|hingga|sampai)\s*([a-z]+)$/i.exec(text)
  if (rangeMatch) {
    const startIdx = DAY_INDEX.get(rangeMatch[1].toLowerCase())
    const endIdx = DAY_INDEX.get(rangeMatch[2].toLowerCase())
    if (startIdx !== undefined && endIdx !== undefined) {
      if (startIdx <= endIdx) {
        return OPERATING_DAYS.slice(startIdx, endIdx + 1)
      }
      return [...OPERATING_DAYS.slice(startIdx), ...OPERATING_DAYS.slice(0, endIdx + 1)]
    }
  }

  return normalizeOperatingDays(text.split(/[,;&]+/))
}

// Mem-parse balik string jam_operasional dari DB agar checkbox hari & dropdown jam terisi akurat.
export function parseOperatingHours(rawValue) {
  const text = String(rawValue ?? '').trim()
  if (!text) return { days: [], openTime: '', closeTime: '' }

  const timeRangeRegex = /(\d{1,2}[.:]\d{2})\s*(?:–|-|s\/?d|hingga|sampai)\s*(\d{1,2}[.:]\d{2})(?:\s*wib)?/i
  const timeMatch = timeRangeRegex.exec(text)
  const openTime = timeMatch ? normalizeTimeString(timeMatch[1]) : ''
  const closeTime = timeMatch ? normalizeTimeString(timeMatch[2]) : ''

  let daysPart = text
  if (timeMatch) {
    daysPart = text.slice(0, timeMatch.index).replace(/[|·,\s–-]+$/g, '').trim()
  } else {
    const parts = text.split(/[|·]/)
    daysPart = parts[0]?.trim() || ''
  }

  const days = parseDaysText(daysPart)
  return { days, openTime, closeTime }
}

export function validateOperatingHours({ days = [], openTime = '', closeTime = '' } = {}) {
  const normalizedDays = normalizeOperatingDays(days)
  const open = normalizeTimeString(openTime)
  const close = normalizeTimeString(closeTime)

  if (normalizedDays.length === 0 && !open && !close) return ''
  if (normalizedDays.length === 0 || !open || !close) {
    return 'Lengkapi pilihan hari, jam buka, dan jam tutup operasional.'
  }

  const openMinutes = timeToMinutes(open)
  const closeMinutes = timeToMinutes(close)
  if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) {
    return 'Jam tutup harus lebih akhir daripada jam buka.'
  }

  return ''
}
