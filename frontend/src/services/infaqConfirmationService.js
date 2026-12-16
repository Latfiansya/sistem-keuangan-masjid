import { apiRequest } from '../utils/apiClient.js'
import { dataSource } from '../utils/env.js'
import { getDangerousInputMessage, hasDangerousInput } from '../utils/inputSecurity.js'

export const INFAQ_PAYMENT_METHODS = ['Transfer Bank', 'QRIS', 'Tunai']

export const INFAQ_STATUS_META = {
  menunggu: { label: 'Menunggu', tone: 'waiting' },
  terverifikasi: { label: 'Terverifikasi', tone: 'verified' },
  belum_terverifikasi: { label: 'Belum Terverifikasi', tone: 'unverified' },
}

const INDONESIAN_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

export function getTodayWibDisplayDate(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value])
  )
  const monthLabel = INDONESIAN_MONTHS[Number(parts.month) - 1] || parts.month
  return `${Number(parts.day)} ${monthLabel} ${parts.year}`
}

export function normalizeWhatsappInput(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (!/^\+?[\d\s().-]+$/.test(text)) return null
  let digits = text.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0062')) digits = `62${digits.slice(4)}`
  else if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return /^62[0-9]{7,13}$/.test(digits) ? digits : null
}

function hasForbiddenChars(value, allowMultiline = false) {
  return [...String(value ?? '')].some((character) => {
    const code = character.codePointAt(0)
    if (code === 127) return true
    if (code < 32) return !(allowMultiline && [9, 10, 13].includes(code))
    return false
  })
}

export function validatePublicInfaqForm(values) {
  const errors = {}
  const isAnonymous = values?.isAnonymous === true

  if (!isAnonymous) {
    const donorName = String(values?.donorName ?? '').trim()
    if (!donorName) {
      errors.donorName = 'Nama pemberi infaq wajib diisi atau centang opsi Tampilkan sebagai Hamba Allah.'
    } else if (donorName.length > 120 || hasForbiddenChars(donorName, false)) {
      errors.donorName = 'Nama pemberi infaq maksimal 120 karakter.'
    } else if (hasDangerousInput(donorName)) {
      errors.donorName = getDangerousInputMessage('Nama pemberi infaq')
    }
  }

  const normalizedWa = normalizeWhatsappInput(values?.whatsappNumber)
  if (!String(values?.whatsappNumber ?? '').trim()) {
    errors.whatsappNumber = 'Nomor WhatsApp wajib diisi.'
  } else if (!normalizedWa) {
    errors.whatsappNumber = 'Masukkan nomor WhatsApp Indonesia yang valid (contoh: 081234567890).'
  }

  const amountStr = String(values?.amount ?? '').trim()
  if (!/^\d{1,12}$/.test(amountStr) || Number(amountStr) <= 0) {
    errors.amount = 'Masukkan nominal infaq berupa angka bulat positif.'
  }

  if (!INFAQ_PAYMENT_METHODS.includes(values?.paymentMethod)) {
    errors.paymentMethod = 'Pilih metode pembayaran yang tersedia.'
  }

  const note = String(values?.note ?? '')
  if (note.length > 300 || hasForbiddenChars(note, true)) {
    errors.note = 'Catatan maksimal 300 karakter.'
  } else if (hasDangerousInput(note)) {
    errors.note = getDangerousInputMessage('Catatan')
  }

  return errors
}

function formatRupiahSimple(amount) {
  const plain = String(Math.abs(Math.round(Number(amount || 0))))
  return `Rp ${plain.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export async function submitPublicInfaqConfirmation(values, { signal } = {}) {
  signal?.throwIfAborted()
  const isAnonymous = values.isAnonymous === true
  const donorName = isAnonymous ? 'Hamba Allah' : String(values.donorName ?? '').trim()
  const normalizedWa = normalizeWhatsappInput(values.whatsappNumber) || String(values.whatsappNumber ?? '').trim()
  const amount = Number(values.amount)
  const paymentMethod = values.paymentMethod || 'Transfer Bank'
  const note = String(values.note ?? '').trim()

  if (dataSource === 'mock') {
    const today = getTodayWibDisplayDate()
    const wibFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    const compact = wibFormatter.format(new Date()).replace(/-/g, '')
    const kodeReferensi = `INF-${compact}-01`
    const whatsappMessage = [
      'Assalamu’alaikum Takmir Masjid Al-Hidayah, saya ingin mengonfirmasi infaq.',
      `Kode Referensi: ${kodeReferensi}`,
      `Nama: ${donorName}`,
      `Nomor WhatsApp: ${normalizedWa}`,
      `Tanggal: ${today}`,
      `Nominal: ${formatRupiahSimple(amount)}`,
      `Metode Pembayaran: ${paymentMethod}`,
      ...(note ? [`Catatan: ${note}`] : []),
      'Mohon lampirkan bukti transfer/QRIS setelah mengirim pesan ini.',
    ].join('\n')
    const targetWhatsapp = '6281234567890'
    return {
      kodeReferensi,
      donorName,
      isAnonymous,
      whatsappNumber: normalizedWa,
      claimedAmount: amount,
      paymentMethod,
      dateDisplay: today,
      note,
      targetWhatsapp,
      whatsappMessage,
      whatsappUrl: `https://wa.me/${targetWhatsapp}?text=${encodeURIComponent(whatsappMessage)}`,
    }
  }

  return apiRequest('/public/infaq-confirmations', {
    method: 'POST',
    body: {
      donorName,
      isAnonymous,
      whatsappNumber: String(values.whatsappNumber ?? '').trim(),
      amount,
      paymentMethod,
      note,
      website: String(values.website ?? ''),
    },
    signal,
  })
}

export async function listAdminInfaqConfirmations({ status = '', search = '' } = {}, { signal } = {}) {
  signal?.throwIfAborted()
  if (dataSource === 'mock') {
    return {
      items: [],
      counts: { all: 0, menunggu: 0, terverifikasi: 0, belum_terverifikasi: 0 },
      pendingCount: 0,
    }
  }

  const params = new URLSearchParams()
  if (status && status !== 'all') params.set('status', status)
  if (search && search.trim()) params.set('search', search.trim())
  const query = params.toString() ? `?${params.toString()}` : ''
  const data = await apiRequest(`/admin/infaq-confirmations${query}`, { signal })
  if (!data || !Array.isArray(data.items) || !data.counts) {
    throw new Error('Format data konfirmasi infaq API tidak sesuai kontrak.')
  }
  return data
}

export async function verifyAdminInfaqConfirmation(id, payload, { signal } = {}) {
  signal?.throwIfAborted()
  if (dataSource === 'mock') {
    throw new Error('Verifikasi konfirmasi infaq hanya tersedia pada mode API.')
  }
  return apiRequest(`/admin/infaq-confirmations/${encodeURIComponent(id)}/verify`, {
    method: 'POST',
    body: {
      verifiedAmount: Number(payload.verifiedAmount),
      categoryId: payload.categoryId,
      paymentMethod: payload.paymentMethod,
      adminNote: String(payload.adminNote ?? '').trim(),
    },
    signal,
  })
}

export async function markAdminInfaqUnverified(id, payload = {}, { signal } = {}) {
  signal?.throwIfAborted()
  if (dataSource === 'mock') {
    throw new Error('Pembaruan status konfirmasi infaq hanya tersedia pada mode API.')
  }
  return apiRequest(`/admin/infaq-confirmations/${encodeURIComponent(id)}/mark-unverified`, {
    method: 'POST',
    body: {
      adminNote: String(payload.adminNote ?? '').trim(),
    },
    signal,
  })
}
