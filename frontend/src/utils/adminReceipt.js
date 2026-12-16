import { getDangerousInputMessage, hasDangerousInput } from './inputSecurity.js'

export const receiptTypes = [
  { value: 'pemasukan', label: 'Pemasukan' },
  { value: 'pengeluaran', label: 'Pengeluaran' },
]
export const receiptMethods = ['Tunai', 'Transfer Bank', 'QRIS']
export const emptyReceipt = { type: 'pemasukan', payer: '', amount: '', purpose: '', method: '', date: '' }
// Batas panjang mengikuti kolom t_kwitansi (telah_terima_dari 150) dan uraian (255).
export const receiptTextLimits = { payer: 100, purpose: 255 }

export function receiptDateToIso(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (!match || Number(match[3]) === 0) return ''
  const iso = `${match[3]}-${match[2]}-${match[1]}`
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === iso ? iso : ''
}

export function receiptDateFromIso(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const formatted = value.split('-').reverse().join('/')
  return receiptDateToIso(formatted) === value ? formatted : ''
}

// Menyusun objek tampilan kwitansi dari item riwayat konfirmasi infaq sebagai fallback aman.
export function buildFallbackReceiptFromInfaqItem(item) {
  if (!item || !item.receiptId) return null
  const verifiedIso = typeof item.verifiedAt === 'string' && item.verifiedAt.length >= 10
    ? item.verifiedAt.slice(0, 10)
    : item.createdDateWib || ''
  const date = receiptDateFromIso(verifiedIso)
  const payer = item.isAnonymous ? 'Hamba Allah' : (String(item.donorName || '').trim() || 'Hamba Allah')
  const amount = item.verifiedAmount ?? item.claimedAmount ?? 0
  return {
    id: String(item.receiptId),
    number: item.receiptNumber || '',
    type: 'pemasukan',
    payer,
    purpose: `Infaq dari ${payer}`,
    method: item.paymentMethod || 'Transfer Bank',
    amount: String(amount),
    date,
    transactionId: item.transactionId || null,
    categoryId: item.categoryId || null,
    categoryLabel: item.categoryLabel || '',
    status: 'Aktif',
    cancelledAt: null,
  }
}

export function getLocalReceiptDate(date = new Date()) {
  return [date.getDate(), date.getMonth() + 1, date.getFullYear()].map((part, index) => String(part).padStart(index === 2 ? 4 : 2, '0')).join('/')
}

export function validateReceipt(values) {
  const errors = {}
  const type = values.type === 'pengeluaran' ? 'pengeluaran' : 'pemasukan'
  if (values.type !== undefined && !['pemasukan', 'pengeluaran'].includes(values.type)) {
    errors.type = 'Pilih jenis kwitansi yang valid.'
  }
  const payerLabel = type === 'pengeluaran' ? 'Nama penerima dana' : 'Nama pemberi infaq'
  const purposeLabel = type === 'pengeluaran' ? 'Keperluan pengeluaran' : 'Tujuan pembayaran'
  for (const [field, label, limit] of [['payer', payerLabel, receiptTextLimits.payer], ['purpose', purposeLabel, receiptTextLimits.purpose]]) {
    const text = String(values[field] ?? '')
    if (!text.trim()) errors[field] = `${label} wajib diisi.`
    else if (text.trim().length > limit || [...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) errors[field] = `${label} tidak valid atau terlalu panjang.`
    else if (hasDangerousInput(text)) errors[field] = getDangerousInputMessage(label)
  }
  if (!/^\d{1,12}$/.test(values.amount) || Number(values.amount) <= 0) errors.amount = 'Masukkan rupiah bulat positif, maksimal 999.999.999.999, tanpa desimal.'
  if (!receiptMethods.includes(values.method)) errors.method = 'Pilih metode pembayaran.'
  if (!receiptDateToIso(values.date)) errors.date = 'Masukkan tanggal yang valid dalam format dd/mm/yyyy.'
  return errors
}

export function receiptAmountInWords(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 999999999999) throw new Error('Nominal di luar rentang terbilang.')
  const units = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']
  function spell(value) {
    if (value < 12) return units[value]
    if (value < 20) return `${spell(value - 10)} belas`
    if (value < 100) return `${spell(Math.floor(value / 10))} puluh ${spell(value % 10)}`.trim()
    if (value < 200) return `seratus ${spell(value - 100)}`.trim()
    if (value < 1000) return `${spell(Math.floor(value / 100))} ratus ${spell(value % 100)}`.trim()
    if (value < 2000) return `seribu ${spell(value - 1000)}`.trim()
    for (const [divisor, label] of [[1000000000, 'miliar'], [1000000, 'juta'], [1000, 'ribu']]) {
      if (value >= divisor) return `${spell(Math.floor(value / divisor))} ${label} ${spell(value % divisor)}`.trim()
    }
  }
  const words = amount === 0 ? 'nol' : spell(amount)
  return `${words[0].toUpperCase()}${words.slice(1)} rupiah`
}
