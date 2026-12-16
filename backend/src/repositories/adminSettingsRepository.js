import { getDefaultDatabasePool, toBool, withDatabaseClient, withDatabaseTransaction } from '../config/database.js'
import { createHttpError } from '../utils/httpError.js'
import { mapDbErrorToHttpError } from '../utils/financeMapping.js'
import {
  DEFAULT_INFAQ_NOTE,
  DEFAULT_WA_CONFIRMATION_TEMPLATE,
  DEFAULT_WA_UNVERIFIED_TEMPLATE,
  DEFAULT_WA_VERIFIED_TEMPLATE,
} from '../utils/infaqWhatsapp.js'
import { createAgendaRepository } from './agendaRepository.js'
import {
  inspectDonationSchema,
  readDonationBankAccounts,
  syncDonationBankTable,
} from './donationBankRepository.js'

function toNullableNumber(value) {
  return value === null || value === undefined ? null : Number(value)
}

function toOptionalBool(value, defaultValue = true) {
  return value === null || value === undefined ? defaultValue : toBool(value)
}

async function resolveAuditUserId(db, auditUserId) {
  if (auditUserId !== null && auditUserId !== undefined) {
    return Number(auditUserId)
  }
  const [activeRows] = await db.query(
    `SELECT id FROM m_pengguna WHERE status = 'Aktif' ORDER BY id ASC LIMIT 1`
  )
  if (activeRows[0]?.id) return Number(activeRows[0].id)

  const [fallbackRows] = await db.query(`SELECT id FROM m_pengguna ORDER BY id ASC LIMIT 1`)
  if (fallbackRows[0]?.id) return Number(fallbackRows[0].id)

  throw createHttpError(
    503,
    'SERVICE_UNAVAILABLE',
    'Akun pencatat pada m_pengguna belum tersedia di database.'
  )
}

function formatProfile(profil, settings) {
  return {
    name: profil?.nama_masjid || '',
    tagline: profil?.tagline || '',
    description: profil?.deskripsi || '',
    location: profil?.lokasi || '',
    foundedYear: toNullableNumber(profil?.tahun_berdiri),
    buildingArea: toNullableNumber(profil?.luas_bangunan_m2),
    buildingAreaNote: profil?.keterangan_luas || '',
    capacity: toNullableNumber(profil?.kapasitas_jamaah),
    capacityNote: profil?.keterangan_kapasitas || '',
    vision: profil?.visi || '',
    managementPeriod: profil?.periode_pengurus || '',
    address: settings?.alamat_lengkap || '',
    contact: settings?.telepon || '',
    photoPath: profil?.foto_path || null,
    logoPath: profil?.logo_path || null,
  }
}

const PROFILE_COLUMNS = `nama_masjid, tagline, deskripsi, lokasi, tahun_berdiri, luas_bangunan_m2, keterangan_luas,
                kapasitas_jamaah, keterangan_kapasitas, visi, periode_pengurus, foto_path, logo_path`

function formatWebsiteSettings(row) {
  return {
    whatsapp: row?.nomor_whatsapp || '',
    email: row?.email_pengurus || '',
    address: row?.alamat_lengkap || '',
    mapsUrl: row?.link_gmaps || '',
    phone: row?.telepon || '',
    phoneNote: row?.keterangan_telepon || '',
    phone2: row?.telepon_2 || '',
    phoneNote2: row?.keterangan_telepon_2 || '',
    hours: row?.jam_operasional || '',
    mapLabel: row?.label_peta || '',
    publicReportEnabled: row ? toBool(row.laporan_publik_aktif) : true,
  }
}

const WEBSITE_SETTINGS_COLUMNS = `laporan_publik_aktif, nomor_whatsapp, email_pengurus, alamat_lengkap, link_gmaps,
                telepon, keterangan_telepon, telepon_2, keterangan_telepon_2, jam_operasional, label_peta`

// Data access layer profil masjid, agenda, donasi, dan pengaturan website pengurus menggunakan MariaDB/MySQL.
export function createAdminSettingsRepository(db = getDefaultDatabasePool()) {
  const agendaRepository = createAgendaRepository(db)

  return {
    async getProfile() {
      const { profilRows, settingsRows } = await withDatabaseClient(db, async (conn) => {
        const [profilResult] = await conn.query(
          `SELECT ${PROFILE_COLUMNS}
           FROM m_profil_masjid
           WHERE id = 1
           LIMIT 1`
        )
        const [settingsResult] = await conn.query(
          `SELECT alamat_lengkap, telepon
           FROM m_pengaturan_website
           WHERE id = 1
           LIMIT 1`
        )
        return { profilRows: profilResult, settingsRows: settingsResult }
      })

      return formatProfile(profilRows[0], settingsRows[0])
    },

    async saveProfile(nextProfile, auditUserId = null) {
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            await conn.query(
              `INSERT INTO m_profil_masjid (
                 id, nama_masjid, tagline, deskripsi, lokasi, tahun_berdiri, luas_bangunan_m2, keterangan_luas,
                 kapasitas_jamaah, keterangan_kapasitas, visi, periode_pengurus, created_by
               )
               VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 nama_masjid = VALUES(nama_masjid),
                 tagline = VALUES(tagline),
                 deskripsi = VALUES(deskripsi),
                 lokasi = VALUES(lokasi),
                 tahun_berdiri = VALUES(tahun_berdiri),
                 luas_bangunan_m2 = VALUES(luas_bangunan_m2),
                 keterangan_luas = VALUES(keterangan_luas),
                 kapasitas_jamaah = VALUES(kapasitas_jamaah),
                 keterangan_kapasitas = VALUES(keterangan_kapasitas),
                 visi = VALUES(visi),
                 periode_pengurus = VALUES(periode_pengurus),
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = ?`,
              [
                nextProfile.name,
                nextProfile.tagline || null,
                nextProfile.description || null,
                nextProfile.location || null,
                nextProfile.foundedYear,
                nextProfile.buildingArea,
                nextProfile.buildingAreaNote || null,
                nextProfile.capacity,
                nextProfile.capacityNote || null,
                nextProfile.vision || null,
                nextProfile.managementPeriod || null,
                userId,
                userId,
              ]
            )
            const [profilRows] = await conn.query(
              `SELECT ${PROFILE_COLUMNS}
               FROM m_profil_masjid
               WHERE id = 1
               LIMIT 1`
            )

            let settingsRows
            if (nextProfile.address !== undefined || nextProfile.contact !== undefined) {
              const [currentSettingsRows] = await conn.query(
                `SELECT alamat_lengkap, telepon
                 FROM m_pengaturan_website
                 WHERE id = 1
                 LIMIT 1`
              )
              const existingRow = currentSettingsRows[0] ?? {}
              const nextAddress =
                nextProfile.address !== undefined ? (nextProfile.address || null) : (existingRow.alamat_lengkap ?? null)
              const nextPhone =
                nextProfile.contact !== undefined ? (nextProfile.contact || null) : (existingRow.telepon ?? null)

              await conn.query(
                `INSERT INTO m_pengaturan_website (id, alamat_lengkap, telepon, created_by)
                 VALUES (1, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   alamat_lengkap = VALUES(alamat_lengkap),
                   telepon = VALUES(telepon),
                   updated_at = CURRENT_TIMESTAMP,
                   updated_by = ?`,
                [nextAddress, nextPhone, userId, userId]
              )
              const [updatedSettingsRows] = await conn.query(
                `SELECT alamat_lengkap, telepon
                 FROM m_pengaturan_website
                 WHERE id = 1
                 LIMIT 1`
              )
              settingsRows = updatedSettingsRows
            } else {
              const [existingSettingsRows] = await conn.query(
                `SELECT alamat_lengkap, telepon
                 FROM m_pengaturan_website
                 WHERE id = 1
                 LIMIT 1`
              )
              settingsRows = existingSettingsRows
            }

            return formatProfile(profilRows[0], settingsRows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async getAgenda() {
      return agendaRepository.findAdminAgenda()
    },

    async findAgendaById(id) {
      return agendaRepository.findAgendaById(id)
    },

    async insertAgenda(input, auditUserId = null) {
      return agendaRepository.insertAgenda(input, auditUserId)
    },

    async updateAgendaById(id, input, auditUserId = null) {
      return agendaRepository.updateAgendaById(id, input, auditUserId)
    },

    async deleteAgendaById(id, auditUserId = null) {
      return agendaRepository.deleteAgendaById(id, auditUserId)
    },

    async getDonationSettings() {
      const { row, accounts } = await withDatabaseClient(db, async (conn) => {
        const [settingsRows] = await conn.query(
          `SELECT id, qris_path, nomor_whatsapp, telepon,
                  catatan_infaq, template_wa_konfirmasi,
                  template_wa_terverifikasi, template_wa_belum_terverifikasi,
                  qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif
           FROM m_pengaturan_website
           WHERE id = 1
           LIMIT 1`
        )
        const bankResult = await readDonationBankAccounts(conn)
        return {
          row: settingsRows[0] ?? null,
          accounts: bankResult.accounts,
        }
      })

      const qrisPath = row?.qris_path?.trim() || null
      const contactPhone = row?.telepon?.trim() || ''
      const whatsappNumber = contactPhone || row?.nomor_whatsapp?.trim() || ''
      const first = accounts[0] ?? { bankName: '', accountNumber: '', accountName: '' }
      const second = accounts[1] ?? { bankName: '', accountNumber: '', accountName: '' }

      return {
        qrisFile: qrisPath,
        qrisEnabled: Boolean(qrisPath) && toOptionalBool(row?.qris_aktif, true),
        bankAccounts: accounts.map(({ id, bankName, accountNumber, accountName }) => ({
          id,
          bankName,
          accountNumber,
          accountName,
        })),
        bankName: first.bankName,
        accountNumber: first.accountNumber,
        accountName: first.accountName,
        bankName2: second.bankName,
        accountNumber2: second.accountNumber,
        accountName2: second.accountName,
        bankEnabled: accounts.length > 0 && toOptionalBool(row?.transfer_bank_aktif, true),
        whatsappNumber,
        contactPhone,
        whatsappEnabled: Boolean(contactPhone) && toOptionalBool(row?.konfirmasi_wa_aktif, true),
        messageTemplate: row?.template_wa_konfirmasi || DEFAULT_WA_CONFIRMATION_TEMPLATE,
        verifiedMessageTemplate: row?.template_wa_terverifikasi || DEFAULT_WA_VERIFIED_TEMPLATE,
        unverifiedMessageTemplate: row?.template_wa_belum_terverifikasi || DEFAULT_WA_UNVERIFIED_TEMPLATE,
        donationNote: row?.catatan_infaq || DEFAULT_INFAQ_NOTE,
      }
    },

    async saveDonationSettings(nextSettings, auditUserId = null) {
      const targetAccounts = Array.isArray(nextSettings.bankAccounts)
        ? nextSettings.bankAccounts
        : []
      const catatanInfaq = String(nextSettings.donationNote ?? '').trim() || DEFAULT_INFAQ_NOTE
      const templateKonfirmasi = String(nextSettings.messageTemplate ?? '').trim() || DEFAULT_WA_CONFIRMATION_TEMPLATE
      const templateTerverifikasi = String(nextSettings.verifiedMessageTemplate ?? '').trim() || DEFAULT_WA_VERIFIED_TEMPLATE
      const templateBelumTerverifikasi = String(nextSettings.unverifiedMessageTemplate ?? '').trim() || DEFAULT_WA_UNVERIFIED_TEMPLATE
      const qrisAktif = nextSettings.qrisEnabled === true ? 1 : 0
      const transferBankAktif = nextSettings.bankEnabled === true ? 1 : 0
      const konfirmasiWaAktif = nextSettings.whatsappEnabled === true ? 1 : 0

      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            const { bankTable, hasLegacyBankColumns } = await inspectDonationSchema(conn)
            let savedAccounts = []

            if (bankTable) {
              savedAccounts = await syncDonationBankTable(conn, bankTable, targetAccounts, userId)
              if (nextSettings.skipWhatsappUpdate) {
                await conn.query(
                  `INSERT INTO m_pengaturan_website (
                     id, catatan_infaq, template_wa_konfirmasi, template_wa_terverifikasi,
                     template_wa_belum_terverifikasi, qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif, created_by
                   )
                   VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE
                     catatan_infaq = VALUES(catatan_infaq),
                     template_wa_konfirmasi = VALUES(template_wa_konfirmasi),
                     template_wa_terverifikasi = VALUES(template_wa_terverifikasi),
                     template_wa_belum_terverifikasi = VALUES(template_wa_belum_terverifikasi),
                     qris_aktif = VALUES(qris_aktif),
                     transfer_bank_aktif = VALUES(transfer_bank_aktif),
                     konfirmasi_wa_aktif = VALUES(konfirmasi_wa_aktif),
                     updated_at = CURRENT_TIMESTAMP,
                     updated_by = ?`,
                  [
                    catatanInfaq,
                    templateKonfirmasi,
                    templateTerverifikasi,
                    templateBelumTerverifikasi,
                    qrisAktif,
                    transferBankAktif,
                    konfirmasiWaAktif,
                    userId,
                    userId,
                  ]
                )
              } else {
                await conn.query(
                  `INSERT INTO m_pengaturan_website (
                     id, nomor_whatsapp, catatan_infaq, template_wa_konfirmasi, template_wa_terverifikasi,
                     template_wa_belum_terverifikasi, qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif, created_by
                   )
                   VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE
                     nomor_whatsapp = VALUES(nomor_whatsapp),
                     catatan_infaq = VALUES(catatan_infaq),
                     template_wa_konfirmasi = VALUES(template_wa_konfirmasi),
                     template_wa_terverifikasi = VALUES(template_wa_terverifikasi),
                     template_wa_belum_terverifikasi = VALUES(template_wa_belum_terverifikasi),
                     qris_aktif = VALUES(qris_aktif),
                     transfer_bank_aktif = VALUES(transfer_bank_aktif),
                     konfirmasi_wa_aktif = VALUES(konfirmasi_wa_aktif),
                     updated_at = CURRENT_TIMESTAMP,
                     updated_by = ?`,
                  [
                    nextSettings.whatsappNumber || null,
                    catatanInfaq,
                    templateKonfirmasi,
                    templateTerverifikasi,
                    templateBelumTerverifikasi,
                    qrisAktif,
                    transferBankAktif,
                    konfirmasiWaAktif,
                    userId,
                    userId,
                  ]
                )
              }

              const [settingsRows] = await conn.query(
                `SELECT qris_path, nomor_whatsapp, telepon, catatan_infaq, template_wa_konfirmasi,
                        template_wa_terverifikasi, template_wa_belum_terverifikasi,
                        qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif
                 FROM m_pengaturan_website
                 WHERE id = 1
                 LIMIT 1`
              )
              const row = settingsRows[0]
              const first = savedAccounts[0] ?? { bankName: '', accountNumber: '', accountName: '' }
              const second = savedAccounts[1] ?? { bankName: '', accountNumber: '', accountName: '' }
              const contactPhone = row?.telepon?.trim() || ''
              return {
                ...nextSettings,
                qrisFile: row?.qris_path || nextSettings.qrisFile || null,
                qrisEnabled: toBool(row?.qris_aktif),
                bankAccounts: savedAccounts.map(({ id, bankName, accountNumber, accountName }) => ({
                  id,
                  bankName,
                  accountNumber,
                  accountName,
                })),
                bankName: first.bankName,
                accountNumber: first.accountNumber,
                accountName: first.accountName,
                bankName2: second.bankName,
                accountNumber2: second.accountNumber,
                accountName2: second.accountName,
                bankEnabled: toBool(row?.transfer_bank_aktif),
                whatsappNumber: contactPhone || row?.nomor_whatsapp || '',
                contactPhone,
                whatsappEnabled: toBool(row?.konfirmasi_wa_aktif),
                donationNote: row?.catatan_infaq || catatanInfaq,
                messageTemplate: row?.template_wa_konfirmasi || templateKonfirmasi,
                verifiedMessageTemplate: row?.template_wa_terverifikasi || templateTerverifikasi,
                unverifiedMessageTemplate: row?.template_wa_belum_terverifikasi || templateBelumTerverifikasi,
              }
            }

            if (!hasLegacyBankColumns) {
              throw createHttpError(
                503,
                'SERVICE_UNAVAILABLE',
                'Tabel rekening infaq belum tersedia di database.'
              )
            }

            if (targetAccounts.length > 1) {
              throw createHttpError(
                503,
                'SERVICE_UNAVAILABLE',
                'Penyimpanan lebih dari 1 rekening membutuhkan tabel rekening infaq di database.'
              )
            }

            const firstInput = targetAccounts[0] ?? { bankName: '', accountNumber: '', accountName: '' }
            await conn.query(
              `INSERT INTO m_pengaturan_website (
                 id, bank_nama, bank_no_rekening, bank_atas_nama,
                 catatan_infaq, template_wa_konfirmasi, template_wa_terverifikasi,
                 template_wa_belum_terverifikasi, qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif, created_by
               )
               VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 bank_nama = VALUES(bank_nama),
                 bank_no_rekening = VALUES(bank_no_rekening),
                 bank_atas_nama = VALUES(bank_atas_nama),
                 catatan_infaq = VALUES(catatan_infaq),
                 template_wa_konfirmasi = VALUES(template_wa_konfirmasi),
                 template_wa_terverifikasi = VALUES(template_wa_terverifikasi),
                 template_wa_belum_terverifikasi = VALUES(template_wa_belum_terverifikasi),
                 qris_aktif = VALUES(qris_aktif),
                 transfer_bank_aktif = VALUES(transfer_bank_aktif),
                 konfirmasi_wa_aktif = VALUES(konfirmasi_wa_aktif),
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = ?`,
              [
                firstInput.bankName || null,
                firstInput.accountNumber || null,
                firstInput.accountName || null,
                catatanInfaq,
                templateKonfirmasi,
                templateTerverifikasi,
                templateBelumTerverifikasi,
                qrisAktif,
                transferBankAktif,
                konfirmasiWaAktif,
                userId,
                userId,
              ]
            )
            const [legacyRows] = await conn.query(
              `SELECT qris_path, bank_nama, bank_no_rekening, bank_atas_nama, nomor_whatsapp, telepon,
                      catatan_infaq, template_wa_konfirmasi, template_wa_terverifikasi,
                      template_wa_belum_terverifikasi, qris_aktif, transfer_bank_aktif, konfirmasi_wa_aktif
               FROM m_pengaturan_website
               WHERE id = 1
               LIMIT 1`
            )

            const row = legacyRows[0]
            const legacyAccount =
              row?.bank_nama && row?.bank_no_rekening && row?.bank_atas_nama
                ? [{
                    id: '1',
                    bankName: row.bank_nama,
                    accountNumber: row.bank_no_rekening,
                    accountName: row.bank_atas_nama,
                  }]
                : []
            const contactPhone = row?.telepon?.trim() || ''
            return {
              ...nextSettings,
              qrisFile: row?.qris_path || nextSettings.qrisFile || null,
              qrisEnabled: toBool(row?.qris_aktif),
              bankAccounts: legacyAccount,
              bankName: row?.bank_nama || '',
              accountNumber: row?.bank_no_rekening || '',
              accountName: row?.bank_atas_nama || '',
              bankName2: '',
              accountNumber2: '',
              accountName2: '',
              bankEnabled: toBool(row?.transfer_bank_aktif),
              whatsappNumber: contactPhone || row?.nomor_whatsapp || '',
              contactPhone,
              whatsappEnabled: toBool(row?.konfirmasi_wa_aktif),
              donationNote: row?.catatan_infaq || catatanInfaq,
              messageTemplate: row?.template_wa_konfirmasi || templateKonfirmasi,
              verifiedMessageTemplate: row?.template_wa_terverifikasi || templateTerverifikasi,
              unverifiedMessageTemplate: row?.template_wa_belum_terverifikasi || templateBelumTerverifikasi,
            }
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },

    async getWebsiteSettings() {
      const [rows] = await db.query(
        `SELECT ${WEBSITE_SETTINGS_COLUMNS}
         FROM m_pengaturan_website
         WHERE id = 1
         LIMIT 1`
      )

      return formatWebsiteSettings(rows[0])
    },

    async saveWebsiteSettings(nextSettings, auditUserId = null) {
      try {
        const userId = await resolveAuditUserId(db, auditUserId)
        return await withDatabaseTransaction(
          db,
          async (conn) => {
            await conn.query(
              `INSERT INTO m_pengaturan_website (
                 id, nomor_whatsapp, email_pengurus, alamat_lengkap, link_gmaps, laporan_publik_aktif,
                 telepon, keterangan_telepon, telepon_2, keterangan_telepon_2, jam_operasional, label_peta, created_by
               )
               VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 nomor_whatsapp = VALUES(nomor_whatsapp),
                 email_pengurus = VALUES(email_pengurus),
                 alamat_lengkap = VALUES(alamat_lengkap),
                 link_gmaps = VALUES(link_gmaps),
                 laporan_publik_aktif = VALUES(laporan_publik_aktif),
                 telepon = VALUES(telepon),
                 keterangan_telepon = VALUES(keterangan_telepon),
                 telepon_2 = VALUES(telepon_2),
                 keterangan_telepon_2 = VALUES(keterangan_telepon_2),
                 jam_operasional = VALUES(jam_operasional),
                 label_peta = VALUES(label_peta),
                 updated_at = CURRENT_TIMESTAMP,
                 updated_by = ?`,
              [
                nextSettings.whatsapp || null,
                nextSettings.email || null,
                nextSettings.address || null,
                nextSettings.mapsUrl || null,
                nextSettings.publicReportEnabled ? 1 : 0,
                String(nextSettings.phone ?? '').trim() || null,
                String(nextSettings.phoneNote ?? '').trim() || null,
                String(nextSettings.phone2 ?? '').trim() || null,
                String(nextSettings.phoneNote2 ?? '').trim() || null,
                nextSettings.hours || null,
                nextSettings.mapLabel || null,
                userId,
                userId,
              ]
            )
            const [rows] = await conn.query(
              `SELECT ${WEBSITE_SETTINGS_COLUMNS}
               FROM m_pengaturan_website
               WHERE id = 1
               LIMIT 1`
            )

            return formatWebsiteSettings(rows[0])
          },
          userId
        )
      } catch (error) {
        throw mapDbErrorToHttpError(error)
      }
    },
  }
}

export const defaultAdminSettingsRepository = createAdminSettingsRepository()
