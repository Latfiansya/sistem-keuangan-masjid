import { defaultReceiptRepository } from '../repositories/receiptRepository.js'
import { createHttpError } from '../utils/httpError.js'
import { assertSafeText } from '../utils/inputSecurity.js'
import { hasControlChars, parseIsoCalendarDate, parseTransactionAmount } from './adminFinanceService.js'

// Nilai jenis dan metode mengikuti check constraint ck_t_kwitansi_jenis & ck_t_kwitansi_metode.
export const RECEIPT_TYPES = ['pemasukan', 'pengeluaran']
export const RECEIPT_METHODS = ['Tunai', 'Transfer', 'QRIS']

function badRequest(message) {
  return createHttpError(400, 'BAD_REQUEST', message)
}

function validateText(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${label} wajib diisi.`)
  if (value.trim().length > max || hasControlChars(value, false)) {
    throw badRequest(`${label} tidak boleh mengandung karakter kontrol atau melebihi ${max} karakter.`)
  }
  assertSafeText(value, label)
  return value.trim()
}

function validateReceiptPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw badRequest('Payload kwitansi tidak valid.')
  const rawType = payload.type ?? payload.jenis ?? 'pemasukan'
  if (typeof rawType !== 'string' || !RECEIPT_TYPES.includes(rawType)) {
    throw badRequest('Jenis kwitansi harus pemasukan atau pengeluaran.')
  }
  if (!RECEIPT_METHODS.includes(payload.method)) throw badRequest('Metode pembayaran harus Tunai, Transfer, atau QRIS.')
  if (parseIsoCalendarDate(payload.date) === null) throw badRequest('Tanggal kwitansi harus berupa tanggal kalender yang valid (YYYY-MM-DD).')
  const amount = parseTransactionAmount(payload.amount)
  if (amount === null) throw badRequest('Nominal harus berupa bilangan bulat Rupiah lebih dari 0.')
  const payerLabel = rawType === 'pengeluaran' ? 'Nama penerima dana' : 'Nama pemberi infaq'
  const purposeLabel = rawType === 'pengeluaran' ? 'Keterangan pengeluaran' : 'Keterangan pembayaran'
  return {
    type: rawType,
    payer: validateText(payload.payer, payerLabel, 150),
    purpose: validateText(payload.purpose, purposeLabel, 255),
    method: payload.method,
    amount,
    date: payload.date,
  }
}

// Business logic layer kwitansi mandiri (tidak otomatis membuat transaksi di t_transaksi).
export function createReceiptService(repository = defaultReceiptRepository) {
  return {
    async list() {
      const receipts = await repository.findAll()
      return { receipts, totalCount: receipts.length }
    },

    async create(payload, auditUserId = null) {
      return repository.create(validateReceiptPayload(payload), auditUserId)
    },

    async update(id, payload, auditUserId = null) {
      const updated = await repository.update(id, validateReceiptPayload(payload), auditUserId)
      if (!updated) throw createHttpError(404, 'NOT_FOUND', 'Kwitansi tidak ditemukan.')
      return updated
    },

    // Kwitansi tidak dihapus, melainkan dibatalkan agar nomornya tidak dipakai ulang.
    // Pembatalan kwitansi tidak pernah menghapus t_transaksi (withTransaction diabaikan demi integritas data kas).
    async cancel(id, _payload = {}, auditUserId = null) {
      const cancelled = await repository.cancelById(id, auditUserId)
      if (!cancelled) throw createHttpError(404, 'NOT_FOUND', 'Kwitansi tidak ditemukan.')
      return { receipt: cancelled.receipt, deletedTransactionId: null }
    },
  }
}

export const defaultReceiptService = createReceiptService()
