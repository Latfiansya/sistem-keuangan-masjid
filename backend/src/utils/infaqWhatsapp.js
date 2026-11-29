export const ALLOWED_INFAQ_PAYMENT_METHODS = ['Transfer Bank', 'QRIS', 'Tunai']

export const RECEIPT_METHOD_BY_INFAQ_METHOD = {
  'Transfer Bank': 'Transfer',
  Transfer: 'Transfer',
  QRIS: 'QRIS',
  Tunai: 'Tunai',
}

export const DEFAULT_INFAQ_NOTE =
  'Periksa nama penerima sebelum transfer dan simpan bukti infaq.'

export const DEFAULT_WA_CONFIRMATION_TEMPLATE = [
  'Assalamu’alaikum Takmir Masjid Al-Hidayah, saya ingin mengonfirmasi infaq.',
  'Kode Referensi: [Kode Referensi]',
  'Nama: [Nama pemberi infaq]',
  'Tanggal: [Tanggal]',
  'Nominal: [Nominal]',
  'Metode Pembayaran: [Metode pembayaran]',
  'Catatan: [Catatan]',
  'Terima kasih.',
].join('\n')

export const DEFAULT_WA_VERIFIED_TEMPLATE =
  'Assalamu’alaikum [Nama pemberi infaq], terima kasih atas infaq sebesar [Nominal] (Ref: [Kode Referensi]). Dana telah kami terima dan tercatat pada kas Masjid Al-Hidayah. Jazakumullahu khairan katsiran.'

export const DEFAULT_WA_UNVERIFIED_TEMPLATE =
  'Assalamu’alaikum [Nama pemberi infaq], terkait konfirmasi infaq Ref: [Kode Referensi] sebesar [Nominal], mutasi dana belum kami temukan. Mohon kirimkan kembali bukti transfer/QRIS agar dapat kami verifikasi. Terima kasih.'

const INDONESIAN_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]
const WA_PATTERN = /^62[0-9]{7,13}$/
const METHOD_PREFIX_PATTERN = /^\[Metode:\s*(Transfer Bank|QRIS|Tunai)\](?:\r?\n)?([\s\S]*)$/i

// Menormalisasi berbagai format nomor Indonesia (08..., +628..., 628..., spasi/strip) ke ^62[0-9]{7,13}$.
export function normalizeIndonesianWhatsapp(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim()
  if (!text) return null
  // Hanya izinkan digit, tanda + di awal, spasi, titik, kurung, atau tanda hubung.
  if (!/^\+?[\d\s().-]+$/.test(text)) return null
  let digits = text.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0062')) digits = `62${digits.slice(4)}`
  else if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return WA_PATTERN.test(digits) ? digits : null
}

export function getWibDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value])
  )
  const year = parts.year
  const month = parts.month
  const day = parts.day
  const monthLabel = INDONESIAN_MONTHS[Number(month) - 1] || month
  return {
    isoDate: `${year}-${month}-${day}`,
    compactDate: `${year}${month}${day}`,
    displayDate: `${Number(day)} ${monthLabel} ${year}`,
  }
}

export function formatWibDateFromIso(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''))
  if (!match) return getWibDateParts().displayDate
  const [, year, month, day] = match
  const monthLabel = INDONESIAN_MONTHS[Number(month) - 1] || month
  return `${Number(day)} ${monthLabel} ${year}`
}

export function formatRupiahText(amount) {
  const numeric = Math.round(Number(amount || 0))
  const plain = String(Math.abs(Number.isFinite(numeric) ? numeric : 0))
  return `Rp ${plain.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export function getInfaqReferencePrefix(date = new Date()) {
  const { compactDate } = getWibDateParts(date)
  return `INF-${compactDate}-`
}

// Menghitung nomor urut harian berikutnya (mulai 1) untuk prefix INF-YYYYMMDD- dari daftar kode yang sudah ada.
export function nextInfaqSequence(existingCodes = [], prefix = '') {
  let maxSequence = 0
  for (const rawCode of existingCodes) {
    const code = String(rawCode ?? '').trim()
    if (!code.startsWith(prefix)) continue
    const suffix = code.slice(prefix.length)
    if (!/^\d+$/.test(suffix)) continue
    const parsed = Number(suffix)
    if (Number.isSafeInteger(parsed) && parsed > maxSequence) {
      maxSequence = parsed
    }
  }
  return maxSequence + 1
}

// Membentuk kode referensi urutan harian bersih: INF-YYYYMMDD-01, INF-YYYYMMDD-02, ..., INF-YYYYMMDD-100.
export function buildInfaqReferenceCode(date = new Date(), sequence = 1) {
  const seq = Number.isSafeInteger(sequence) && sequence > 0 ? sequence : 1
  return `${getInfaqReferencePrefix(date)}${String(seq).padStart(2, '0')}`
}

export function generateInfaqReferenceCode(date = new Date(), sequence = 1) {
  return buildInfaqReferenceCode(date, sequence)
}

export function normalizeInfaqPaymentMethod(rawMethod, fallback = 'Transfer Bank') {
  const value = String(rawMethod ?? '').trim()
  if (value === 'Transfer') return 'Transfer Bank'
  if (ALLOWED_INFAQ_PAYMENT_METHODS.includes(value)) return value
  return fallback
}

// Menyimpan metode pembayaran pada metadata terstruktur di kolom catatan (batas constraint <= 500 karakter).
export function encodeConfirmationNote(paymentMethod, note = '') {
  const method = normalizeInfaqPaymentMethod(paymentMethod)
  const prefix = `[Metode: ${method}]`
  const cleanNote = String(note ?? '').trim()
  if (!cleanNote) return prefix
  const maxNoteLen = 500 - prefix.length - 1
  return `${prefix}\n${cleanNote.slice(0, maxNoteLen)}`
}

export function decodeConfirmationNote(rawCatatan) {
  const text = String(rawCatatan ?? '').trim()
  if (!text) return { paymentMethod: 'Transfer Bank', note: '' }
  const match = METHOD_PREFIX_PATTERN.exec(text)
  if (!match) {
    return { paymentMethod: 'Transfer Bank', note: text }
  }
  return {
    paymentMethod: normalizeInfaqPaymentMethod(match[1]),
    note: String(match[2] ?? '').trim(),
  }
}

function insertBeforeClosing(message, extraLines) {
  if (!extraLines.length) return message
  const lines = message.split('\n')
  const closingIdx = lines.findIndex((line) => /^\s*terima\s+kasih/i.test(line))
  if (closingIdx >= 0) {
    lines.splice(closingIdx, 0, ...extraLines)
    return lines.join('\n')
  }
  return `${message}\n${extraLines.join('\n')}`
}

// Merender template WA dengan dukungan multi-alias (anti bracket bocor), sisipan metode/tanggal, dan pengingat bukti.
export function renderInfaqWhatsappMessage(
  template,
  {
    kodeReferensi = '',
    donorName = 'Hamba Allah',
    whatsappNumber = '',
    dateDisplay = getWibDateParts().displayDate,
    amount = 0,
    paymentMethod = 'Transfer Bank',
    note = '',
  } = {},
  { mode = 'confirmation' } = {}
) {
  const fallbackTemplate =
    mode === 'verified'
      ? DEFAULT_WA_VERIFIED_TEMPLATE
      : mode === 'unverified'
        ? DEFAULT_WA_UNVERIFIED_TEMPLATE
        : DEFAULT_WA_CONFIRMATION_TEMPLATE
  const source = typeof template === 'string' && template.trim() ? template.trim() : fallbackTemplate

  const hasCodePlaceholder = /\[(kode\s+referensi|kode)\]/i.test(source)
  const hasDatePlaceholder = /\[(tanggal\s+infaq|tanggal\s+donasi|tanggal)\]/i.test(source)
  const hasMethodPlaceholder = /\[(metode\s+pembayaran|metode)\]/i.test(source)

  const amountText = formatRupiahText(amount)
  const cleanNote = String(note ?? '').trim()

  let rendered = source
    .replace(/\[(kode\s+referensi|kode)\]/gi, kodeReferensi)
    .replace(/\[(nama\s+pemberi\s+infaq|nama\s+pemberi|nama\s+donatur|nama)\]/gi, donorName || 'Hamba Allah')
    .replace(/\[(nomor\s+whatsapp|no\.?\s*wa|nomor\s+wa)\]/gi, whatsappNumber || '-')
    .replace(/\[(tanggal\s+infaq|tanggal\s+donasi|tanggal)\]/gi, dateDisplay)
    .replace(/\[(nominal|jumlah)\]/gi, amountText)
    .replace(/\[(metode\s+pembayaran|metode)\]/gi, normalizeInfaqPaymentMethod(paymentMethod))

  if (cleanNote) {
    rendered = rendered.replace(/\[catatan\]/gi, cleanNote)
  } else {
    // Hapus baris yang semata memuat label Catatan kosong agar pesan tetap rapi.
    rendered = rendered
      .split('\n')
      .filter((line) => !/^\s*catatan\s*:\s*\[catatan\]\s*;?\s*$/i.test(line))
      .join('\n')
      .replace(/\[catatan\]/gi, '-')
  }

  if (mode === 'confirmation') {
    const missingLines = []
    if (!hasCodePlaceholder && kodeReferensi) missingLines.push(`Kode Referensi: ${kodeReferensi}`)
    if (!hasDatePlaceholder) missingLines.push(`Tanggal: ${dateDisplay}`)
    if (!hasMethodPlaceholder) missingLines.push(`Metode Pembayaran: ${normalizeInfaqPaymentMethod(paymentMethod)}`)
    if (missingLines.length) {
      rendered = insertBeforeClosing(rendered, missingLines)
    }
    if (!/bukti/i.test(rendered)) {
      rendered = `${rendered.trim()}\nMohon lampirkan bukti transfer/QRIS setelah mengirim pesan ini.`
    }
  }

  return rendered.replace(/\n{3,}/g, '\n\n').trim()
}

export function buildWhatsappUrl(normalizedPhone, message) {
  const phone = normalizeIndonesianWhatsapp(normalizedPhone)
  if (!phone) return null
  return `https://wa.me/${phone}?text=${encodeURIComponent(String(message || ''))}`
}
