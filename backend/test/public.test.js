import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApp } from '../src/app.js'
import { createPublicContentRepository } from '../src/repositories/publicContentRepository.js'
import { createAgendaService } from '../src/services/agendaService.js'
import { createPublicContentService } from '../src/services/publicContentService.js'
import { createTestRepositories } from './helpers/testRepositories.js'

const repositories = createTestRepositories()
const agendaService = createAgendaService(repositories.agendaRepository)
const publicContentService = createPublicContentService(repositories.publicContentRepository)

let server
let baseUrl

before(async () => {
  const testApp = createApp({ repositories })
  await new Promise((resolve) => {
    server = testApp.listen(0, '127.0.0.1', resolve)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
})

test('GET /api/public/agenda mengembalikan daftar kegiatan sesuai kontrak', async () => {
  const response = await fetch(`${baseUrl}/api/public/agenda`)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /application\/json/)

  const body = await response.json()
  assert.equal(body.success, true)
  assert.equal(typeof body.data.description, 'string')
  assert.ok(body.data.description.length > 0)
  assert.equal('counts' in body.data, false)
  assert.deepEqual(body.data.groups.map((group) => group.id), ['weekly', 'monthly', 'yearly'])
  assert.deepEqual(body.data.groups.map((group) => group.items.length), [5, 2, 5])

  for (const group of body.data.groups) {
    assert.equal(typeof group.title, 'string')
    assert.equal(typeof group.subtitle, 'string')
    for (const item of group.items) {
      assert.equal(typeof item.name, 'string')
      assert.equal(typeof item.schedule, 'string')
      assert.ok(item.name.length > 0)
      assert.ok(item.schedule.length > 0)
    }
  }
})

test('GET /api/public/content mengembalikan konten publik tanpa agenda dan menjaga placeholder aman', async () => {
  const response = await fetch(`${baseUrl}/api/public/content`)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /application\/json/)

  const body = await response.json()
  assert.equal(body.success, true)

  const content = body.data
  assert.equal('agenda' in content, false)
  assert.equal(content.name, 'Masjid Al-Hidayah')
  assert.equal(typeof content.address, 'string')
  assert.equal(Number.isInteger(content.copyrightYear), true)
  assert.equal(typeof content.heroDescription, 'string')
  assert.equal(typeof content.vision, 'string')
  assert.equal(Array.isArray(content.missions), true)
  assert.equal(content.missions.length, 4)

  // Statistik harus konsisten dengan tahun berdiri serta nilai profil.
  assert.deepEqual(content.statistics.map((item) => item.id), ['founded', 'area', 'capacity'])
  const founded = content.statistics.find((item) => item.id === 'founded')
  assert.equal(Number(founded.value), content.profile.foundedYear)
  for (const stat of content.statistics.filter((item) => item.amount !== undefined)) {
    assert.equal(Number.isInteger(stat.amount), true)
    assert.equal(stat.value, `${stat.amount} ${stat.unit}`)
    assert.equal(typeof stat.profileLabel, 'string')
    assert.equal(typeof stat.description, 'string')
  }

  // Program kemakmuran memakai icon yang didukung HomePage.
  assert.equal(content.programs.length, 3)
  for (const program of content.programs) {
    assert.ok(['heart', 'health', 'economy'].includes(program.icon))
    assert.equal(typeof program.title, 'string')
    assert.equal(typeof program.description, 'string')
  }

  // Profil masjid lengkap dengan linimasa dan 7 pengurus.
  assert.equal(content.profile.managementPeriod, '2023–2025')
  assert.deepEqual(content.profile.timeline.map((event) => event.year), [1980, 2000])
  assert.equal(content.profile.members.length, 7)

  // Data kontak & donasi yang belum dikonfirmasi wajib tetap false/null.
  assert.deepEqual(content.contact.information.map((item) => item.id), ['address', 'phone', 'hours'])
  for (const info of content.contact.information) {
    assert.equal(info.verified, false)
    assert.equal(info.value, null)
  }
  assert.deepEqual(content.contact.location, { verified: false, url: null })
  assert.deepEqual(content.contact.donation.qris, { verified: false, imageSrc: null })
  assert.deepEqual(content.contact.donation.bank, {
    verified: false,
    name: null,
    number: null,
    recipient: null,
  })
  assert.deepEqual(content.contact.donation.bank2, {
    verified: false,
    name: null,
    number: null,
    recipient: null,
  })
})

test('metode selain GET pada endpoint publik mengembalikan JSON 404', async () => {
  const response = await fetch(`${baseUrl}/api/public/agenda`, { method: 'POST' })
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), {
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route tidak ditemukan.' },
  })
})

test('salinan data sumber terisolasi dari mutasi pemanggil', async () => {
  const agendaCopy = await agendaService.getPublicAgenda()
  agendaCopy.groups[0].items.pop()

  const contentCopy = await publicContentService.getPublicContent()
  contentCopy.profile.members.pop()

  const [agendaResponse, contentResponse] = await Promise.all([
    fetch(`${baseUrl}/api/public/agenda`),
    fetch(`${baseUrl}/api/public/content`),
  ])
  const agendaBody = await agendaResponse.json()
  const contentBody = await contentResponse.json()

  assert.equal(agendaBody.data.groups[0].items.length, 5)
  assert.equal(contentBody.data.profile.members.length, 7)
})

test('createPublicContentRepository memakai 1 koneksi client secara berurutan tanpa pool burst', async () => {
  let connectCount = 0
  let releaseCount = 0
  let directPoolQueryCount = 0
  const queriedSql = []

  const spyPool = {
    async query() {
      directPoolQueryCount += 1
      return [[], []]
    },
    async getConnection() {
      connectCount += 1
      return {
        async query(sql) {
          queriedSql.push(sql)
          if (sql.includes('m_profil_masjid')) {
            return [
              [
                {
                  nama_masjid: 'Masjid Al-Hidayah',
                  tagline: 'Tagline Beranda',
                  deskripsi: 'Deskripsi Lengkap Profil',
                  luas_bangunan_m2: 265,
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {
          releaseCount += 1
        },
      }
    },
  }

  const repo = createPublicContentRepository(spyPool)
  const content = await repo.findPublicContent()

  assert.equal(connectCount, 1)
  assert.equal(releaseCount, 1)
  assert.equal(directPoolQueryCount, 0)
  assert.equal(queriedSql.length, 7)
  assert.equal(queriedSql.some((sql) => sql.includes('keu_masjid.')), false)
  assert.equal(content.heroDescription, 'Tagline Beranda')
  assert.equal(content.profile.introduction, 'Deskripsi Lengkap Profil')
  assert.equal(content.profile.contactTitle, 'Ingin Berkontribusi?')
  assert.equal(
    content.profile.contactDescription,
    'Punya pertanyaan seputar agenda kegiatan, layanan masjid, atau penyaluran infaq?'
  )
  assert.equal(content.statistics.find((item) => item.id === 'area')?.label, 'Luas Bangunan')

  const repoWithLegacyOfficerTag = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('FROM m_pengurus')) {
            return [[
              { id: 1, nama: 'Jiyamta', jabatan: 'KETUA', keterangan: '[[card:white]]', urutan: 1 },
              { id: 2, nama: 'Tri', jabatan: 'PELINDUNG', keterangan: '[[card:lime]] ( Kepala Dukuh )', urutan: 2 },
            ], []]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const publicWithOfficers = await repoWithLegacyOfficerTag.findPublicContent()
  assert.equal('note' in publicWithOfficers.profile.members[0], false)
  assert.equal(publicWithOfficers.profile.members[1].note, '( Kepala Dukuh )')
})

test('GET /api/public/content menyertakan hingga 4 rekening terverifikasi, menyaring data tidak terverifikasi, dan fallback aman', async () => {
  const serviceUnverified = createPublicContentService({
    async findPublicContent() {
      return {
        name: 'Masjid Al-Hidayah',
        contact: {
          introduction: '',
          information: [],
          location: { verified: false, url: null },
          donation: {
            qris: { verified: false, imageSrc: null },
            banks: [
              { verified: true, name: 'BSI', number: '007123456789', recipient: 'Takmir' },
              { verified: false, name: 'BPD', number: '999', recipient: 'Bocoran' },
            ],
            bank: { verified: true, name: 'BSI', number: '007123456789', recipient: 'Takmir' },
            bank2: { verified: false, name: 'BPD', number: '999', recipient: 'Bocoran' },
          },
        },
      }
    },
  })
  const sanitized = await serviceUnverified.getPublicContent()
  assert.equal(sanitized.contact.donation.banks.length, 1)
  assert.deepEqual(sanitized.contact.donation.bank2, {
    verified: false,
    name: null,
    number: null,
    recipient: null,
  })

  const repoFourBanks = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('m_rekening_donasi')) {
            return [
              [
                {
                  id: 1,
                  nama_bank: 'Bank Syariah Indonesia',
                  no_rekening: '007123456789',
                  atas_nama: 'Takmir Masjid Al-Hidayah',
                  urutan: 1,
                },
                {
                  id: 2,
                  nama_bank: 'Bank BPD DIY Syariah',
                  no_rekening: '800112233445',
                  atas_nama: 'Panitia Pembangunan Masjid Al-Hidayah',
                  urutan: 2,
                },
                {
                  id: 3,
                  nama_bank: 'Bank Muamalat',
                  no_rekening: '511000223344',
                  atas_nama: 'Lazis Masjid Al-Hidayah',
                  urutan: 3,
                },
                {
                  id: 4,
                  nama_bank: 'BRI',
                  no_rekening: '002901001234',
                  atas_nama: 'Operasional Masjid Al-Hidayah',
                  urutan: 4,
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const repoContent = await createPublicContentService(repoFourBanks).getPublicContent()
  assert.equal(repoContent.contact.donation.banks.length, 4)
  assert.deepEqual(repoContent.contact.donation.bank, {
    verified: true,
    name: 'Bank Syariah Indonesia',
    number: '007123456789',
    recipient: 'Takmir Masjid Al-Hidayah',
  })
  assert.deepEqual(repoContent.contact.donation.bank2, {
    verified: true,
    name: 'Bank BPD DIY Syariah',
    number: '800112233445',
    recipient: 'Panitia Pembangunan Masjid Al-Hidayah',
  })

  // Fallback ke kolom legacy m_pengaturan_website bila tabel rekening terpisah belum ada (MariaDB errno 1146)
  const repoFallbackLegacy = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (/FROM (m_rekening_donasi|rekening_donasi|m_rek|m_rekening)\b/.test(sql)) {
            const error = new Error("Table doesn't exist")
            error.errno = 1146
            error.code = 'ER_NO_SUCH_TABLE'
            throw error
          }
          if (sql.includes('m_pengaturan_website')) {
            return [
              [
                {
                  bank_nama: 'Bank Syariah Indonesia',
                  bank_no_rekening: '007123456789',
                  bank_atas_nama: 'Takmir Masjid Al-Hidayah',
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const fallbackContent = await createPublicContentService(repoFallbackLegacy).getPublicContent()
  assert.equal(fallbackContent.contact.donation.bank.verified, true)
  assert.equal(fallbackContent.contact.donation.banks.length, 1)
  assert.deepEqual(fallbackContent.contact.donation.bank2, {
    verified: false,
    name: null,
    number: null,
    recipient: null,
  })
})

test('GET /api/public/content memetakan lokasi Google Maps, label_peta, embedUrl, serta fallback koordinat dan sanitasi', async () => {
  // 1) Sanitasi membuang label & embedUrl bila verified !== true
  const unverifiedService = createPublicContentService({
    async findPublicContent() {
      return {
        name: 'Masjid Al-Hidayah',
        contact: {
          introduction: '',
          information: [],
          location: {
            verified: false,
            url: 'https://maps.app.goo.gl/Bocoran',
            label: 'Lokasi Tersembunyi',
            embedUrl: 'https://maps.google.com/maps?q=Bocoran&output=embed',
          },
          donation: {
            qris: { verified: false, imageSrc: null },
            banks: [],
            bank: { verified: false, name: null, number: null, recipient: null },
            bank2: { verified: false, name: null, number: null, recipient: null },
          },
        },
      }
    },
  })
  const sanitizedHidden = await unverifiedService.getPublicContent()
  assert.deepEqual(sanitizedHidden.contact.location, { verified: false, url: null })

  // 2) Repository dengan link_gmaps koordinat & label_peta menghasilkan url, label, dan embedUrl valid
  const repoMaps = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('m_pengaturan_website')) {
            return [
              [
                {
                  alamat_lengkap: 'Sorolaten, Sidokarto, Godean, Sleman',
                  link_gmaps: 'https://www.google.com/maps/place/Masjid+Al-Hidayah/@-7.775123,110.295456,17z',
                  label_peta: 'Masjid Al-Hidayah Sorolaten',
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const mappedContent = await createPublicContentService(repoMaps).getPublicContent()
  assert.equal(mappedContent.contact.location.verified, true)
  assert.equal(
    mappedContent.contact.location.url,
    'https://www.google.com/maps/place/Masjid+Al-Hidayah/@-7.775123,110.295456,17z'
  )
  assert.equal(mappedContent.contact.location.label, 'Masjid Al-Hidayah Sorolaten')
  assert.equal(
    mappedContent.contact.location.embedUrl,
    'https://maps.google.com/maps?q=-7.775123%2C110.295456&t=&z=16&ie=UTF8&iwloc=&output=embed'
  )

  // 3) Fallback ke latitude & longitude saat link_gmaps kosong, serta short link memakai alamat/label untuk embed
  const repoCoordFallback = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('m_pengaturan_website')) {
            return [
              [
                {
                  alamat_lengkap: 'Sorolaten, Sleman',
                  link_gmaps: null,
                  latitude: '-7.775',
                  longitude: '110.295',
                  label_peta: 'Sorolaten, Sidokarto',
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const coordContent = await createPublicContentService(repoCoordFallback).getPublicContent()
  assert.equal(coordContent.contact.location.verified, true)
  assert.equal(
    coordContent.contact.location.url,
    'https://www.google.com/maps/search/?api=1&query=-7.775%2C110.295'
  )
  assert.equal(coordContent.contact.location.label, 'Sorolaten, Sidokarto')
  assert.match(coordContent.contact.location.embedUrl, /output=embed$/)
})

test('GET /api/public/content menyinkronkan toggle Paket C (D-21) TINYINT(1) 0/1, catatan_infaq, dan nomor WA dari telepon', async () => {
  const repoD21 = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('m_pengaturan_website')) {
            return [
              [
                {
                  telepon: '0812-5215-5394',
                  laporan_publik_aktif: 0,
                  qris_path: '/api/public/files/qris/abc',
                  qris_aktif: 0,
                  transfer_bank_aktif: 1,
                  konfirmasi_wa_aktif: 1,
                  catatan_infaq: 'Simpan bukti transfer resmi.',
                  template_wa_konfirmasi: 'Halo Takmir [Kode Referensi]',
                },
              ],
              [],
            ]
          }
          if (sql.includes('m_rekening_donasi')) {
            return [
              [
                {
                  id: 1,
                  nama_bank: 'BPD DIY',
                  no_rekening: '065221001019',
                  atas_nama: 'Masjid Al-Hidayah',
                  urutan: 1,
                },
              ],
              [],
            ]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const content = await createPublicContentService(repoD21).getPublicContent()
  assert.strictEqual(content.publicReportEnabled, false)
  assert.strictEqual(content.contact.donation.qrisEnabled, false)
  assert.deepEqual(content.contact.donation.qris, { verified: false, imageSrc: null })
  assert.strictEqual(content.contact.donation.bankEnabled, true)
  assert.equal(content.contact.donation.banks.length, 1)
  assert.strictEqual(content.contact.donation.whatsappEnabled, true)
  assert.equal(content.contact.donation.contactWhatsapp, '6281252155394')
  assert.equal(content.contact.donation.donationNote, 'Simpan bukti transfer resmi.')
})

test('GET /api/public/content mendukung 2 nomor kontak pada contact.phones, menyaring entri tidak terverifikasi, dan menjaga Kontak 1 sebagai satu-satunya nomor WA konfirmasi infaq', async () => {
  const repoTwoPhones = createPublicContentRepository({
    async getConnection() {
      return {
        async query(sql) {
          if (sql.includes('m_pengaturan_website')) {
            return [[{
              telepon: '0812-1111-2222',
              keterangan_telepon: 'H. Ahmad (Ketua Takmir)',
              telepon_2: '+62 813-9876-5432',
              keterangan_telepon_2: 'Ibu Siti (Bendahara)',
              konfirmasi_wa_aktif: 1,
            }], []]
          }
          return [[], []]
        },
        release() {},
      }
    },
  })
  const twoPhonesContent = await createPublicContentService(repoTwoPhones).getPublicContent()
  assert.deepEqual(twoPhonesContent.contact.phones, [
    { verified: true, number: '0812-1111-2222', note: 'H. Ahmad (Ketua Takmir)' },
    { verified: true, number: '+62 813-9876-5432', note: 'Ibu Siti (Bendahara)' },
  ])
  const phoneInfo = twoPhonesContent.contact.information.find((item) => item.id === 'phone')
  assert.equal(phoneInfo.verified, true)
  assert.equal(phoneInfo.value, '0812-1111-2222')
  assert.equal(phoneInfo.note, 'H. Ahmad (Ketua Takmir)')
  // Nomor tujuan WA konfirmasi infaq wajib tetap berasal dari Kontak 1 saja
  assert.equal(twoPhonesContent.contact.donation.contactPhone, '0812-1111-2222')
  assert.equal(twoPhonesContent.contact.donation.contactWhatsapp, '6281211112222')

  // Sanitasi membuang entri phones yang belum verified
  const sanitized = await createPublicContentService({
    async findPublicContent() {
      return {
        name: 'Masjid Al-Hidayah',
        contact: {
          introduction: '',
          phones: [
            { verified: true, number: '081211112222', note: 'Utama' },
            { verified: false, number: '089999999999', note: 'Bocoran' },
          ],
          information: [],
          location: { verified: false, url: null },
          donation: {
            qris: { verified: false, imageSrc: null },
            banks: [],
            bank: { verified: false, name: null, number: null, recipient: null },
            bank2: { verified: false, name: null, number: null, recipient: null },
          },
        },
      }
    },
  }).getPublicContent()
  assert.deepEqual(sanitized.contact.phones, [{ verified: true, number: '081211112222', note: 'Utama' }])
})
