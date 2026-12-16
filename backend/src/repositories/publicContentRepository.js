import { getDefaultDatabasePool, toBool, withDatabaseClient } from '../config/database.js'
import {
  DEFAULT_INFAQ_NOTE,
  DEFAULT_WA_CONFIRMATION_TEMPLATE,
  normalizeIndonesianWhatsapp,
} from '../utils/infaqWhatsapp.js'
import {
  buildMapsUrlFromCoordinates,
  isValidGoogleMapsUrl,
  resolveGoogleMapsEmbedUrl,
} from '../utils/mapsLocation.js'
import { readDonationBankAccounts } from './donationBankRepository.js'

const PROGRAM_ICONS = ['heart', 'health', 'economy']

function resolveProgramIcon(title = '', index = 0) {
  const lower = String(title).toLowerCase()
  if (lower.includes('inklusi') || lower.includes('ibadah')) return 'heart'
  if (lower.includes('kesehatan')) return 'health'
  if (lower.includes('ekonomi')) return 'economy'
  return PROGRAM_ICONS[index % PROGRAM_ICONS.length]
}

function buildInitials(name = '') {
  const parts = String(name)
    .replace(/\b(drs|dr|s\.pd|s\.km|mph|h|hj)\b\.?/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return 'TM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

const OFFICER_CARD_PREFIX_PATTERN = /^\[\[card:[^\]]+\]\]\s*/i

function stripOfficerCardPrefix(value) {
  return typeof value === 'string' ? value.replace(OFFICER_CARD_PREFIX_PATTERN, '').trim() : ''
}

function isUnknownColumnError(error) {
  return error?.errno === 1054 || error?.code === 'ER_BAD_FIELD_ERROR'
}

function toOptionalBool(value, defaultValue = true) {
  return value === null || value === undefined ? defaultValue : toBool(value)
}

// Data access layer konten publik dari MariaDB/MySQL.
export function createPublicContentRepository(db = getDefaultDatabasePool()) {
  return {
    async findPublicContent() {
      const { profilRows, settingsRows, bankResult, misiRows, programRows, sejarahRows, pengurusRows } =
        await withDatabaseClient(db, async (conn) => {
          const [profilResult] = await conn.query(
            `SELECT id, nama_masjid, deskripsi, foto_path, lokasi, tagline,
                    tahun_berdiri, luas_bangunan_m2, keterangan_luas,
                    kapasitas_jamaah, keterangan_kapasitas, visi, periode_pengurus, logo_path
             FROM m_profil_masjid
             WHERE id = 1
             LIMIT 1`
          )
          let settingsResult
          try {
            const [rows] = await conn.query(
              `SELECT id, laporan_publik_aktif, nomor_whatsapp, email_pengurus,
                      alamat_lengkap, link_gmaps, jam_operasional,
                      telepon, keterangan_telepon, telepon_2, keterangan_telepon_2,
                      latitude, longitude, label_peta,
                      qris_path, catatan_infaq, template_wa_konfirmasi,
                      qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif
               FROM m_pengaturan_website
               WHERE id = 1
               LIMIT 1`
            )
            settingsResult = rows
          } catch (error) {
            if (!isUnknownColumnError(error)) throw error
            try {
              const [rows] = await conn.query(
                `SELECT id, laporan_publik_aktif, nomor_whatsapp, email_pengurus,
                        alamat_lengkap, link_gmaps, jam_operasional,
                        telepon, keterangan_telepon, latitude, longitude, label_peta,
                        qris_path, catatan_infaq, template_wa_konfirmasi,
                        qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif
                 FROM m_pengaturan_website
                 WHERE id = 1
                 LIMIT 1`
              )
              settingsResult = rows
            } catch (secondaryError) {
              if (!isUnknownColumnError(secondaryError)) throw secondaryError
              try {
                const [rows] = await conn.query(
                  `SELECT id, laporan_publik_aktif, nomor_whatsapp, email_pengurus,
                          alamat_lengkap, link_gmaps, jam_operasional,
                          telepon, keterangan_telepon, latitude, longitude, label_peta,
                          qris_path
                   FROM m_pengaturan_website
                   WHERE id = 1
                   LIMIT 1`
                )
                settingsResult = rows
              } catch (fallbackError) {
                if (!isUnknownColumnError(fallbackError)) throw fallbackError
                settingsResult = []
              }
            }
          }
          const donationBankResult = await readDonationBankAccounts(conn, settingsResult[0] ?? null)
          const [misiResult] = await conn.query(
            `SELECT id, isi, urutan
             FROM m_misi_masjid
             ORDER BY urutan ASC, id ASC`
          )
          const [programResult] = await conn.query(
            `SELECT id, judul, deskripsi, urutan
             FROM m_program_masjid
             WHERE aktif = 1
             ORDER BY urutan ASC, id ASC`
          )
          const [sejarahResult] = await conn.query(
            `SELECT id, tahun, label_era, nama_tempat, judul, deskripsi, urutan
             FROM m_sejarah_masjid
             ORDER BY urutan ASC, id ASC`
          )
          const [pengurusResult] = await conn.query(
            `SELECT id, nama, jabatan, keterangan, urutan
             FROM m_pengurus
             WHERE aktif = 1
             ORDER BY urutan ASC, id ASC`
          )
          return {
            profilRows: profilResult,
            settingsRows: settingsResult,
            bankResult: donationBankResult,
            misiRows: misiResult,
            programRows: programResult,
            sejarahRows: sejarahResult,
            pengurusRows: pengurusResult,
          }
        })

      const profil = profilRows[0] ?? null
      const settings = settingsRows[0] ?? null

      // Hash foto unggahan (bagian dari URL) agar frontend dapat mengenali foto bawaan dan tetap memakai overlay hero.
      const photoSha256 = /^\/api\/public\/files\/masjid-photo\/([0-9a-f]{64})$/.exec(profil?.foto_path || '')?.[1] || null

      const addressValue = settings?.alamat_lengkap?.trim() || ''
      const phoneValue =
        settings?.telepon?.trim() || settings?.nomor_whatsapp?.trim() || ''
      const phoneNote = settings?.keterangan_telepon?.trim() || null
      const phone2Value = settings?.telepon_2?.trim() || ''
      const phoneNote2 = settings?.keterangan_telepon_2?.trim() || null
      const phones = []
      if (phoneValue) {
        phones.push({ verified: true, number: phoneValue, note: phoneNote })
      }
      if (phone2Value) {
        phones.push({ verified: true, number: phone2Value, note: phoneNote2 })
      }
      const primaryPhone = phones[0] ?? null
      const hoursValue = settings?.jam_operasional?.trim() || ''
      const rawMapsUrl = settings?.link_gmaps?.trim() || ''
      const mapsUrl = isValidGoogleMapsUrl(rawMapsUrl)
        ? rawMapsUrl
        : buildMapsUrlFromCoordinates(settings?.latitude, settings?.longitude)
      const mapLabel = settings?.label_peta?.trim() || ''
      const mapsEmbedUrl = mapsUrl
        ? resolveGoogleMapsEmbedUrl({
          url: mapsUrl,
          latitude: settings?.latitude,
          longitude: settings?.longitude,
          address: addressValue,
          label: mapLabel,
        })
        : null

      const statistics = []
      if (profil?.tahun_berdiri) {
        statistics.push({
          id: 'founded',
          label: 'Tahun Berdiri',
          value: String(profil.tahun_berdiri),
          icon: 'calendar',
        })
      }
      if (profil?.luas_bangunan_m2) {
        statistics.push({
          id: 'area',
          label: 'Luas Bangunan',
          value: `${profil.luas_bangunan_m2} m²`,
          amount: Number(profil.luas_bangunan_m2),
          unit: 'm²',
          profileLabel: 'Luas Bangunan',
          description: profil.keterangan_luas || '',
          icon: 'expand',
        })
      }
      if (profil?.kapasitas_jamaah) {
        statistics.push({
          id: 'capacity',
          label: 'Kapasitas',
          value: `${profil.kapasitas_jamaah} Jamaah`,
          amount: Number(profil.kapasitas_jamaah),
          unit: 'Jamaah',
          profileLabel: 'Kapasitas Jamaah',
          description: profil.keterangan_kapasitas || '',
          icon: 'users',
        })
      }

      const banks = (bankResult?.accounts || []).map((item) => ({
        verified: true,
        name: item.bankName,
        number: item.accountNumber,
        recipient: item.accountName,
      }))
      const emptyBank = { verified: false, name: null, number: null, recipient: null }
      const qrisSrc = settings?.qris_path?.trim() || null
      const qrisEnabled = toOptionalBool(settings?.qris_aktif, true)
      const bankEnabled = toOptionalBool(settings?.transfer_bank_aktif, true)
      const whatsappEnabled = toOptionalBool(settings?.konfirmasi_wa_aktif, true)
      const officialContactPhone = settings?.telepon?.trim() || ''
      const contactWhatsapp = normalizeIndonesianWhatsapp(officialContactPhone)
      const donationNote = settings?.catatan_infaq?.trim() || DEFAULT_INFAQ_NOTE
      const messageTemplate = settings?.template_wa_konfirmasi?.trim() || DEFAULT_WA_CONFIRMATION_TEMPLATE

      return {
        name: profil?.nama_masjid || 'Masjid Al-Hidayah',
        address: addressValue,
        copyrightYear: new Date().getFullYear(),
        heroDescription: profil?.tagline || profil?.deskripsi || '',
        photoPath: profil?.foto_path || null,
        photoSha256,
        logoPath: profil?.logo_path || null,
        publicReportEnabled: toOptionalBool(settings?.laporan_publik_aktif, true),
        statistics,
        vision: profil?.visi || '',
        missions: misiRows.map((row) => row.isi),
        programs: programRows.map((row, index) => ({
          title: row.judul,
          description: row.deskripsi,
          icon: resolveProgramIcon(row.judul, index),
        })),
        profile: {
          foundedYear: profil?.tahun_berdiri ? Number(profil.tahun_berdiri) : null,
          location: profil?.lokasi || addressValue,
          introduction: profil?.deskripsi || '',
          timeline: sejarahRows.map((row) => ({
            year: Number(row.tahun),
            era: row.label_era || '',
            mosqueName: row.nama_tempat || '',
            title: row.judul,
            description: row.deskripsi || '',
          })),
          managementPeriod: profil?.periode_pengurus || '',
          members: pengurusRows.map((row) => {
            const note = stripOfficerCardPrefix(row.keterangan)
            return {
              initials: buildInitials(row.nama),
              role: row.jabatan,
              name: row.nama,
              ...(note ? { note } : {}),
            }
          }),
          contactTitle: 'Ingin Berkontribusi?',
          contactDescription: 'Punya pertanyaan seputar agenda kegiatan, layanan masjid, atau penyaluran infaq?',
        },
        contact: {
          introduction: '',
          phones,
          information: [
            {
              id: 'address',
              label: 'Alamat',
              verified: Boolean(addressValue),
              value: addressValue || null,
            },
            {
              id: 'phone',
              label: 'Telepon / WhatsApp',
              verified: Boolean(primaryPhone),
              value: primaryPhone ? primaryPhone.number : null,
              note: primaryPhone ? primaryPhone.note : null,
            },
            {
              id: 'hours',
              label: 'Jam Operasional',
              verified: Boolean(hoursValue),
              value: hoursValue || null,
            },
          ],
          location: {
            verified: Boolean(mapsUrl),
            url: mapsUrl || null,
            ...(mapsUrl && mapLabel ? { label: mapLabel } : {}),
            ...(mapsUrl && mapsEmbedUrl ? { embedUrl: mapsEmbedUrl } : {}),
          },
          donation: {
            qrisEnabled,
            bankEnabled,
            whatsappEnabled: whatsappEnabled && Boolean(contactWhatsapp),
            donationNote,
            contactPhone: officialContactPhone || null,
            contactWhatsapp,
            messageTemplate,
            qris: {
              verified: qrisEnabled && Boolean(qrisSrc),
              imageSrc: qrisEnabled ? qrisSrc : null,
            },
            banks: bankEnabled ? banks : [],
            bank: bankEnabled ? (banks[0] ?? { ...emptyBank }) : { ...emptyBank },
            bank2: bankEnabled ? (banks[1] ?? { ...emptyBank }) : { ...emptyBank },
          },
        },
      }
    },
  }
}

export const defaultPublicContentRepository = createPublicContentRepository()

export function findPublicContent() {
  return defaultPublicContentRepository.findPublicContent()
}
