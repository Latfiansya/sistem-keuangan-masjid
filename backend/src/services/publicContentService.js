import { defaultPublicContentRepository } from '../repositories/publicContentRepository.js'
import { isValidGoogleMapsEmbedUrl } from '../utils/mapsLocation.js'

function sanitizeBankAccount(account) {
  const verified = account?.verified === true
  return {
    verified,
    name: verified ? account?.name ?? null : null,
    number: verified ? account?.number ?? null : null,
    recipient: verified ? account?.recipient ?? null : null,
  }
}

// Memastikan data kontak dan donasi yang belum terverifikasi tidak mengirim nilai aktif.
function sanitizePublicContact(contact) {
  if (!contact) return null

  const information = Array.isArray(contact.information)
    ? contact.information.map((item) => {
      const verified = item.verified === true
      const base = {
        id: item.id,
        label: item.label,
        verified,
        value: verified ? item.value ?? null : null,
      }
      if ('note' in item) {
        base.note = verified ? item.note ?? null : null
      }
      return base
    })
    : []

  const phoneInfoItem = information.find((item) => item.id === 'phone')
  const rawPhones = Array.isArray(contact.phones)
    ? contact.phones
    : phoneInfoItem?.verified === true && phoneInfoItem.value
      ? [{ verified: true, number: phoneInfoItem.value, note: phoneInfoItem.note ?? null }]
      : []
  const phones = rawPhones
    .filter((entry) => entry?.verified === true && typeof entry?.number === 'string' && entry.number.trim())
    .slice(0, 2)
    .map((entry) => ({
      verified: true,
      number: entry.number.trim(),
      note: typeof entry?.note === 'string' && entry.note.trim() ? entry.note.trim() : null,
    }))

  const locationVerified = contact.location?.verified === true && Boolean(contact.location?.url)
  const locationLabel = locationVerified ? String(contact.location?.label ?? '').trim() : ''
  const locationEmbedUrl =
    locationVerified && isValidGoogleMapsEmbedUrl(contact.location?.embedUrl)
      ? contact.location.embedUrl.trim()
      : ''
  const qrisEnabled = contact.donation?.qrisEnabled !== false
  const bankEnabled = contact.donation?.bankEnabled !== false
  const qrisVerified = qrisEnabled && contact.donation?.qris?.verified === true

  const sanitizedBanks = bankEnabled && Array.isArray(contact.donation?.banks)
    ? contact.donation.banks.map(sanitizeBankAccount).filter((item) => item.verified).slice(0, 4)
    : []
  const emptyBank = { verified: false, name: null, number: null, recipient: null }
  const bank = bankEnabled ? (sanitizedBanks[0] ?? sanitizeBankAccount(contact.donation?.bank)) : { ...emptyBank }
  const bank2 = bankEnabled ? (sanitizedBanks[1] ?? sanitizeBankAccount(contact.donation?.bank2)) : { ...emptyBank }
  const banks = bankEnabled
    ? (sanitizedBanks.length ? sanitizedBanks : [bank, bank2].filter((item) => item.verified))
    : []

  const contactPhone = typeof contact.donation?.contactPhone === 'string' && contact.donation.contactPhone.trim()
    ? contact.donation.contactPhone.trim()
    : null
  const contactWhatsapp = typeof contact.donation?.contactWhatsapp === 'string' && /^62\d{7,13}$/.test(contact.donation.contactWhatsapp)
    ? contact.donation.contactWhatsapp
    : null
  const whatsappEnabled = contact.donation?.whatsappEnabled === true && Boolean(contactWhatsapp)
  const donationNote = typeof contact.donation?.donationNote === 'string' ? contact.donation.donationNote.trim() : ''
  const messageTemplate = typeof contact.donation?.messageTemplate === 'string' ? contact.donation.messageTemplate.trim() : ''

  return {
    introduction: contact.introduction,
    phones,
    information,
    location: {
      verified: locationVerified,
      url: locationVerified ? contact.location?.url ?? null : null,
      ...(locationLabel ? { label: locationLabel } : {}),
      ...(locationEmbedUrl ? { embedUrl: locationEmbedUrl } : {}),
    },
    donation: {
      qrisEnabled,
      bankEnabled,
      whatsappEnabled,
      ...(donationNote ? { donationNote } : {}),
      ...(contactPhone ? { contactPhone } : {}),
      ...(contactWhatsapp ? { contactWhatsapp } : {}),
      ...(messageTemplate ? { messageTemplate } : {}),
      qris: {
        verified: qrisVerified,
        imageSrc: qrisVerified ? contact.donation?.qris?.imageSrc ?? null : null,
      },
      banks,
      bank,
      bank2,
    },
  }
}

// Business logic layer untuk konten publik bersama tanpa menyertakan agenda.
export function createPublicContentService(repository = defaultPublicContentRepository) {
  return {
    async getPublicContent() {
      const content = await repository.findPublicContent()
      return {
        ...content,
        contact: sanitizePublicContact(content.contact),
      }
    },
  }
}

export const defaultPublicContentService = createPublicContentService()

export function getPublicContent() {
  return defaultPublicContentService.getPublicContent()
}
