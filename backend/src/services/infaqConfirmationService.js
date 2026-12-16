import { defaultInfaqConfirmationRepository } from '../repositories/infaqConfirmationRepository.js'
import { createHttpError } from '../utils/httpError.js'
import { assertSafeText } from '../utils/inputSecurity.js'
import { hasControlChars, parseTransactionAmount } from './adminFinanceService.js'
import {
  ALLOWED_INFAQ_PAYMENT_METHODS,
  RECEIPT_METHOD_BY_INFAQ_METHOD,
  buildWhatsappUrl,
  decodeConfirmationNote,
  formatWibDateFromIso,
  generateInfaqReferenceCode,
  getWibDateParts,
  normalizeIndonesianWhatsapp,
  normalizeInfaqPaymentMethod,
  renderInfaqWhatsappMessage,
} from '../utils/infaqWhatsapp.js'

const VALID_STATUS_FILTERS = ['menunggu', 'terverifikasi', 'belum_terverifikasi']

function buildReplyForItem(item, config) {
  const dateDisplay = formatWibDateFromIso(item.createdDateWib)
  const effectiveAmount = item.verifiedAmount ?? item.claimedAmount
  if (item.status === 'terverifikasi') {
    const whatsappMessage = renderInfaqWhatsappMessage(
      config.verifiedTemplate,
      {
        kodeReferensi: item.kodeReferensi,
        donorName: item.donorName,
        whatsappNumber: item.whatsappNumber,
        dateDisplay,
        amount: effectiveAmount,
        paymentMethod: item.paymentMethod,
        note: item.note,
      },
      { mode: 'verified' }
    )
    return {
      whatsappReplyMessage: whatsappMessage,
      whatsappReplyUrl: buildWhatsappUrl(item.whatsappNumber, whatsappMessage),
    }
  }
  if (item.status === 'belum_terverifikasi') {
    const whatsappMessage = renderInfaqWhatsappMessage(
      config.unverifiedTemplate,
      {
        kodeReferensi: item.kodeReferensi,
        donorName: item.donorName,
        whatsappNumber: item.whatsappNumber,
        dateDisplay,
        amount: effectiveAmount,
        paymentMethod: item.paymentMethod,
        note: item.note,
      },
      { mode: 'unverified' }
    )
    return {
      whatsappReplyMessage: whatsappMessage,
      whatsappReplyUrl: buildWhatsappUrl(item.whatsappNumber, whatsappMessage),
    }
  }
  return { whatsappReplyMessage: '', whatsappReplyUrl: null }
}

function resolveRequestedPaymentMethod(rawMethod) {
  const raw = String(rawMethod ?? '').trim()
  if (raw === 'Transfer') return 'Transfer Bank'
  if (ALLOWED_INFAQ_PAYMENT_METHODS.includes(raw)) return raw
  return null
}

// Business logic layer Konfirmasi Infaq (Publik <-> WhatsApp <-> Admin).
export function createInfaqConfirmationService(repository = defaultInfaqConfirmationRepository) {
  return {
    async submitPublicConfirmation(payload) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Data konfirmasi infaq tidak valid.')
      }

      const config = await repository.getWhatsappConfig()
      if (!config.whatsappEnabled) {
        throw createHttpError(
          403,
          'FORBIDDEN',
          'Layanan konfirmasi infaq melalui WhatsApp saat ini sedang dinonaktifkan oleh pengurus takmir.'
        )
      }

      const targetWhatsapp = normalizeIndonesianWhatsapp(config.contactPhone)
      if (!targetWhatsapp) {
        throw createHttpError(
          400,
          'BAD_REQUEST',
          'Nomor WhatsApp pengurus masjid belum dikonfigurasi dengan valid.'
        )
      }

      // Honeypot anti-bot: jika terisi, abaikan secara aman tanpa menyimpan ke database.
      const honeypotValue = String(payload.website ?? payload.hp ?? '').trim()
      if (honeypotValue) {
        const fakeCode = generateInfaqReferenceCode()
        const { displayDate } = getWibDateParts()
        const whatsappMessage = renderInfaqWhatsappMessage(
          config.confirmationTemplate,
          {
            kodeReferensi: fakeCode,
            donorName: 'Hamba Allah',
            whatsappNumber: '-',
            dateDisplay: displayDate,
            amount: 0,
            paymentMethod: 'Transfer Bank',
            note: '',
          },
          { mode: 'confirmation' }
        )
        return {
          ignored: true,
          kodeReferensi: fakeCode,
          donorName: 'Hamba Allah',
          isAnonymous: true,
          whatsappNumber: '',
          claimedAmount: 0,
          paymentMethod: 'Transfer Bank',
          dateDisplay: displayDate,
          note: '',
          targetWhatsapp,
          whatsappMessage,
          whatsappUrl: buildWhatsappUrl(targetWhatsapp, whatsappMessage),
        }
      }

      const isAnonymous = payload.isAnonymous === true || payload.anonim === true
      let donorName = 'Hamba Allah'
      if (!isAnonymous) {
        const rawName = payload.donorName ?? payload.namaDonatur
        if (typeof rawName !== 'string' || !rawName.trim()) {
          throw createHttpError(
            400,
            'BAD_REQUEST',
            'Nama pemberi infaq wajib diisi atau centang opsi Tampilkan sebagai Hamba Allah.'
          )
        }
        donorName = rawName.trim()
        if (donorName.length > 120 || hasControlChars(donorName, false)) {
          throw createHttpError(400, 'BAD_REQUEST', 'Nama pemberi infaq maksimal 120 karakter tanpa karakter kontrol.')
        }
        assertSafeText(donorName, 'Nama pemberi infaq')
      }

      const whatsappNumber = normalizeIndonesianWhatsapp(payload.whatsappNumber ?? payload.noWhatsapp)
      if (!whatsappNumber) {
        throw createHttpError(
          400,
          'BAD_REQUEST',
          'Nomor WhatsApp tidak valid. Gunakan nomor Indonesia, misalnya 081234567890 atau 6281234567890.'
        )
      }

      const claimedAmount = parseTransactionAmount(payload.amount ?? payload.nominalKlaim)
      if (claimedAmount === null) {
        throw createHttpError(
          400,
          'BAD_REQUEST',
          'Masukkan nominal infaq berupa angka bulat positif tanpa titik desimal.'
        )
      }

      const paymentMethod = resolveRequestedPaymentMethod(payload.paymentMethod ?? payload.metodePembayaran)
      if (!paymentMethod) {
        throw createHttpError(
          400,
          'BAD_REQUEST',
          'Pilih metode pembayaran yang valid (Transfer Bank, QRIS, atau Tunai).'
        )
      }

      const rawNote = payload.note ?? payload.catatan ?? ''
      if (typeof rawNote !== 'string') {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan tidak valid.')
      }
      const note = rawNote.trim()
      if (note.length > 300 || hasControlChars(note, true)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan maksimal 300 karakter tanpa karakter kontrol.')
      }
      assertSafeText(note, 'Catatan')

      const confirmation = await repository.createConfirmation({
        donorName,
        isAnonymous,
        whatsappNumber,
        claimedAmount,
        paymentMethod,
        note,
      })

      const dateDisplay = formatWibDateFromIso(confirmation.createdDateWib)
      const whatsappMessage = renderInfaqWhatsappMessage(
        config.confirmationTemplate,
        {
          kodeReferensi: confirmation.kodeReferensi,
          donorName: confirmation.donorName,
          whatsappNumber: confirmation.whatsappNumber,
          dateDisplay,
          amount: confirmation.claimedAmount,
          paymentMethod: confirmation.paymentMethod,
          note: confirmation.note,
        },
        { mode: 'confirmation' }
      )
      const whatsappUrl = buildWhatsappUrl(targetWhatsapp, whatsappMessage)

      return {
        confirmation,
        kodeReferensi: confirmation.kodeReferensi,
        donorName: confirmation.donorName,
        isAnonymous: confirmation.isAnonymous,
        whatsappNumber: confirmation.whatsappNumber,
        claimedAmount: confirmation.claimedAmount,
        paymentMethod: confirmation.paymentMethod,
        dateDisplay,
        note: confirmation.note,
        targetWhatsapp,
        whatsappMessage,
        whatsappUrl,
      }
    },

    async listAdminConfirmations(query = {}) {
      const rawStatus = typeof query.status === 'string' ? query.status.trim() : ''
      const status = rawStatus === 'all' ? '' : rawStatus
      if (status && !VALID_STATUS_FILTERS.includes(status)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Filter status konfirmasi infaq tidak valid.')
      }
      const search = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : ''

      const [{ items, counts }, config] = await Promise.all([
        repository.listConfirmations({ status, search }),
        repository.getWhatsappConfig(),
      ])

      const enriched = items.map((item) => ({
        ...item,
        ...buildReplyForItem(item, config),
      }))

      return {
        items: enriched,
        counts,
        pendingCount: counts.menunggu,
      }
    },

    async verifyConfirmation(id, payload, auditUserId = null) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Payload verifikasi infaq tidak valid.')
      }

      const verifiedAmount = parseTransactionAmount(payload.verifiedAmount ?? payload.amount)
      if (verifiedAmount === null) {
        throw createHttpError(
          400,
          'BAD_REQUEST',
          'Nominal terverifikasi harus berupa angka bulat positif.'
        )
      }

      const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId.trim() : ''
      if (!categoryId) {
        throw createHttpError(400, 'BAD_REQUEST', 'Pilih kategori dana untuk pencatatan pemasukan.')
      }

      let requestedMethod = null
      if (payload.paymentMethod !== undefined && String(payload.paymentMethod).trim() !== '') {
        requestedMethod = resolveRequestedPaymentMethod(payload.paymentMethod)
        if (!requestedMethod) {
          throw createHttpError(400, 'BAD_REQUEST', 'Metode pembayaran harus Transfer Bank, QRIS, atau Tunai.')
        }
      }

      const rawAdminNote = payload.adminNote ?? ''
      if (typeof rawAdminNote !== 'string') {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan admin tidak valid.')
      }
      const adminNote = rawAdminNote.trim()
      if (adminNote.length > 500 || hasControlChars(adminNote, true)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan admin maksimal 500 karakter tanpa karakter kontrol.')
      }
      assertSafeText(adminNote, 'Catatan admin')

      const result = await repository.verifyConfirmationById(
        id,
        {
          verifiedAmount,
          categoryId,
          adminNote,
          buildVerifiedEntries(lockedRow) {
            const decoded = decodeConfirmationNote(lockedRow.catatan)
            const resolvedMethod = normalizeInfaqPaymentMethod(requestedMethod || decoded.paymentMethod)
            const rawDonor = String(lockedRow.nama_pemberi ?? lockedRow.nama_donatur ?? '').trim()
            const isAnon = lockedRow.anonim === true || !rawDonor || rawDonor.toLowerCase() === 'hamba allah'
            const displayName = isAnon ? 'Hamba Allah' : rawDonor
            const transactionDescription = `Infaq dari ${displayName}`.slice(0, 255)
            const noteParts = [
              `Ref: ${lockedRow.kode_referensi}`,
              `Metode: ${resolvedMethod}`,
              decoded.note ? `Catatan pemberi: ${decoded.note}` : '',
              adminNote ? `Catatan admin: ${adminNote}` : '',
            ].filter(Boolean)

            return {
              transactionDescription,
              transactionNotes: noteParts.join(' · ').slice(0, 1000),
              receiptPayer: displayName.slice(0, 150),
              receiptMethod: RECEIPT_METHOD_BY_INFAQ_METHOD[resolvedMethod] || 'Transfer',
            }
          },
        },
        auditUserId
      )

      if (!result) {
        throw createHttpError(404, 'NOT_FOUND', 'Data konfirmasi infaq tidak ditemukan.')
      }

      const config = await repository.getWhatsappConfig()
      const reply = buildReplyForItem(result.confirmation, config)

      return {
        ...result,
        confirmation: {
          ...result.confirmation,
          ...reply,
        },
        whatsappMessage: reply.whatsappReplyMessage,
        whatsappUrl: reply.whatsappReplyUrl,
      }
    },

    async markConfirmationUnverified(id, payload = {}, auditUserId = null) {
      if (payload !== null && (typeof payload !== 'object' || Array.isArray(payload))) {
        throw createHttpError(400, 'BAD_REQUEST', 'Payload pembaruan status tidak valid.')
      }

      const rawAdminNote = payload?.adminNote ?? ''
      if (typeof rawAdminNote !== 'string') {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan admin tidak valid.')
      }
      const adminNote = rawAdminNote.trim()
      if (adminNote.length > 500 || hasControlChars(adminNote, true)) {
        throw createHttpError(400, 'BAD_REQUEST', 'Catatan admin maksimal 500 karakter tanpa karakter kontrol.')
      }
      assertSafeText(adminNote, 'Catatan admin')

      const updated = await repository.markUnverifiedById(id, { adminNote }, auditUserId)
      if (!updated) {
        throw createHttpError(404, 'NOT_FOUND', 'Data konfirmasi infaq tidak ditemukan.')
      }

      const config = await repository.getWhatsappConfig()
      const reply = buildReplyForItem(updated, config)

      return {
        confirmation: {
          ...updated,
          ...reply,
        },
        whatsappMessage: reply.whatsappReplyMessage,
        whatsappUrl: reply.whatsappReplyUrl,
      }
    },
  }
}

export const defaultInfaqConfirmationService = createInfaqConfirmationService()
