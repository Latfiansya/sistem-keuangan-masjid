import { mockPublicContent } from '../mocks/publicContent.js'
import { apiRequest } from '../utils/apiClient.js'
import { dataSource } from '../utils/env.js'
import { validateOperatingHours } from '../utils/operatingHours.js'
import { getDangerousInputMessage, hasDangerousInput } from '../utils/inputSecurity.js'

export async function getAdminWebsiteSettings({ signal } = {}) {
  signal?.throwIfAborted()
  if (dataSource !== 'mock') {
    const data = await apiRequest('/admin/website-settings', { signal })
    if (!data || typeof data !== 'object') {
      throw new Error('Format pengaturan website API tidak sesuai kontrak.')
    }
    return data
  }
  return {
    whatsapp: '',
    email: '',
    address: mockPublicContent.address,
    mapsUrl: mockPublicContent.contact.location.verified ? mockPublicContent.contact.location.url || '' : '',
    phone: '',
    phoneNote: '',
    phone2: '',
    phoneNote2: '',
    hours: '',
    mapLabel: '',
    publicReportEnabled: true,
  }
}

const isValidPhone = (value) => /^\+?[\d ().-]+$/.test(value) && /^\d{8,15}$/.test(value.replace(/\D/g, ''))

export async function saveAdminWebsiteSettings(values, { signal } = {}) {
  if (dataSource === 'mock') return { ...values }
  return apiRequest('/admin/website-settings', {
    method: 'PUT',
    body: {
      address: values.address || '',
      mapsUrl: values.mapsUrl || '',
      phone: String(values.phone ?? '').trim(),
      phoneNote: String(values.phoneNote ?? '').trim(),
      phone2: String(values.phone2 ?? '').trim(),
      phoneNote2: String(values.phoneNote2 ?? '').trim(),
      hours: String(values.hours ?? '').trim(),
      mapLabel: String(values.mapLabel ?? '').trim(),
      publicReportEnabled: values.publicReportEnabled === true,
    },
    signal,
  })
}

export function validateAdminWebsiteSettings({
  whatsapp = '',
  email = '',
  mapsUrl = '',
  phone = '',
  phoneNote = '',
  phone2 = '',
  phoneNote2 = '',
  address = '',
  mapLabel = '',
  hoursState = null,
} = {}) {
  const errors = {}
  const whatsappValue = String(whatsapp ?? '').trim()
  if (whatsappValue && !isValidPhone(whatsappValue)) errors.whatsapp = 'Masukkan nomor WhatsApp dengan 8–15 digit; gunakan tanda + hanya di awal.'
  const phoneValue = String(phone ?? '').trim()
  if (phoneValue && (phoneValue.length > 20 || !isValidPhone(phoneValue))) errors.phone = 'Masukkan nomor telepon dengan 8–15 digit; tanda + di awal, spasi, kurung, titik atau tanda hubung diperbolehkan.'
  const phone2Value = String(phone2 ?? '').trim()
  const phoneNote2Value = String(phoneNote2 ?? '').trim()
  if (phone2Value && (phone2Value.length > 20 || !isValidPhone(phone2Value))) {
    errors.phone2 = 'Masukkan nomor telepon 2 dengan 8–15 digit; tanda + di awal, spasi, kurung, titik atau tanda hubung diperbolehkan.'
  } else if (phoneNote2Value && !phone2Value) {
    errors.phone2 = 'Isi Nomor Telepon 2 terlebih dahulu jika Nama Kontak 2 diisi.'
  }
  if (phoneNote2Value.length > 100) {
    errors.phoneNote2 = 'Nama kontak 2 tidak boleh melebihi 100 karakter.'
  } else if (hasDangerousInput(phoneNote2Value)) {
    errors.phoneNote2 = getDangerousInputMessage('Nama kontak 2')
  }
  const textChecks = [
    ['phoneNote', phoneNote, 'Nama kontak'],
    ['address', address, 'Alamat lengkap'],
    ['mapLabel', mapLabel, 'Label peta'],
  ]
  for (const [key, value, label] of textChecks) {
    if (typeof value === 'string' && hasDangerousInput(value)) {
      errors[key] = getDangerousInputMessage(label)
    }
  }
  const emailValue = String(email ?? '').trim()
  if (emailValue && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue) || Array.from(emailValue).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))) errors.email = 'Masukkan alamat email yang valid.'
  else if (emailValue && hasDangerousInput(emailValue)) errors.email = getDangerousInputMessage('Email')
  if (hoursState) {
    const hoursError = validateOperatingHours(hoursState)
    if (hoursError) errors.hours = hoursError
  }
  const rawMapsUrl = String(mapsUrl ?? '').trim()
  if (rawMapsUrl) {
    try {
      const url = new URL(rawMapsUrl)
      const googleMaps = ['google.com', 'www.google.com', 'google.co.id', 'www.google.co.id'].includes(url.hostname) && (url.pathname === '/maps' || url.pathname.startsWith('/maps/'))
      const mapsDomain = ['maps.google.com', 'maps.google.co.id'].includes(url.hostname)
      const shortLink = (url.hostname === 'maps.app.goo.gl' && url.pathname.length > 1) || (url.hostname === 'goo.gl' && url.pathname.startsWith('/maps/') && url.pathname.length > 6)
      if (url.protocol !== 'https:' || url.username || url.password || url.port || /\s/.test(rawMapsUrl) || !(googleMaps || mapsDomain || shortLink)) throw new Error('Tautan tidak sesuai.')
    } catch { errors.mapsUrl = 'Masukkan tautan HTTPS Google Maps yang valid, termasuk tautan maps.app.goo.gl.' }
  }
  return errors
}
