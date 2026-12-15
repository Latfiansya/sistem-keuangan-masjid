// Utilitas penyimpanan gaya kartu Pengurus pada kolom eksisting m_pengurus.keterangan tanpa DDL baru.
// Format prefix aman: [[card:white]] atau [[card:lime]] di awal nilai kolom keterangan (VARCHAR 150).

export const OFFICER_CARD_STYLES = ['white', 'lime']
export const MAX_OFFICER_NOTE_LENGTH = 130
export const MAX_OFFICER_KETERANGAN_COLUMN_LENGTH = 150

const CARD_STYLE_PREFIX_PATTERN = /^\[\[card:(white|lime)\]\]/

export function normalizeOfficerCardStyle(value) {
  if (value === null || value === undefined || value === '') return null
  const normalized = String(value).trim().toLowerCase()
  return OFFICER_CARD_STYLES.includes(normalized) ? normalized : null
}

export function isValidOfficerCardStyleInput(value) {
  if (value === null || value === undefined || value === '') return true
  if (typeof value !== 'string') return false
  return OFFICER_CARD_STYLES.includes(value.trim().toLowerCase())
}

export function parseOfficerNote(rawKeterangan) {
  const raw = rawKeterangan === null || rawKeterangan === undefined ? '' : String(rawKeterangan)
  const match = CARD_STYLE_PREFIX_PATTERN.exec(raw)
  if (!match) {
    return {
      note: raw,
      cardStyle: null,
    }
  }
  return {
    note: raw.slice(match[0].length),
    cardStyle: match[1],
  }
}

export function encodeOfficerNote(note, cardStyle) {
  const cleanNote = typeof note === 'string' ? note.trim() : ''
  const normalizedStyle = normalizeOfficerCardStyle(cardStyle)
  if (!normalizedStyle) {
    return cleanNote || null
  }
  const encoded = `[[card:${normalizedStyle}]]${cleanNote}`
  if (encoded.length > MAX_OFFICER_KETERANGAN_COLUMN_LENGTH) {
    throw new Error(`Keterangan melebihi batas panjang ${MAX_OFFICER_NOTE_LENGTH} karakter.`)
  }
  return encoded
}
