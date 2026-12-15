import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { createProfileContentRepository } from '../src/repositories/profileContentRepository.js'
import { createTestRepositories } from './helpers/testRepositories.js'

describe('Endpoint konten profil masjid (/api/admin/profile-content)', () => {
  let server
  let baseUrl

  const send = (path, method, body) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  before(async () => {
    const app = createApp({ repositories: createTestRepositories() })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}/api/admin/profile-content`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('GET mengembalikan keempat bagian konten profil', async () => {
    const res = await fetch(baseUrl)
    assert.equal(res.status, 200)
    const { data } = await res.json()
    assert.deepEqual(Object.keys(data), ['missions', 'programs', 'history', 'officers'])
    assert.equal(data.missions.length, 2)
    assert.equal(data.officers[0].role, 'KETUA')
  })

  it('POST, PUT, dan DELETE misi berjalan dengan validasi isi wajib', async () => {
    const empty = await send('/missions', 'POST', { text: '   ', order: 3 })
    assert.equal(empty.status, 400)

    const tooLong = await send('/missions', 'POST', { text: 'a'.repeat(256), order: 3 })
    assert.equal(tooLong.status, 400)

    const created = await send('/missions', 'POST', { text: '  Memakmurkan kegiatan sosial  ', order: 3 })
    assert.equal(created.status, 201)
    const mission = (await created.json()).data
    assert.equal(mission.text, 'Memakmurkan kegiatan sosial')

    const updated = await send(`/missions/${mission.id}`, 'PUT', { text: 'Memakmurkan kegiatan sosial jamaah', order: 4 })
    assert.equal(updated.status, 200)
    assert.equal((await updated.json()).data.order, 4)

    const deleted = await send(`/missions/${mission.id}`, 'DELETE')
    assert.equal(deleted.status, 200)
    assert.deepEqual((await deleted.json()).data, { deletedId: mission.id })

    const missing = await send(`/missions/${mission.id}`, 'DELETE')
    assert.equal(missing.status, 404)
  })

  it('memvalidasi field wajib program, sejarah, dan pengurus sesuai constraint database', async () => {
    assert.equal((await send('/programs', 'POST', { title: 'Program', description: '' })).status, 400)
    assert.equal((await send('/programs', 'POST', { title: 'Program', description: 'Deskripsi', active: 'ya' })).status, 400)
    assert.equal((await send('/history', 'POST', { year: 1799, title: 'Terlalu lama' })).status, 400)
    assert.equal((await send('/history', 'POST', { year: '1980', title: 'Tahun string' })).status, 400)
    assert.equal((await send('/officers', 'POST', { name: 'Budi', role: '' })).status, 400)
    assert.equal((await send('/officers', 'POST', { name: 'Budi', role: 'a'.repeat(51) })).status, 400)
    assert.equal((await send('/missions', 'POST', { text: 'Misi', order: -1 })).status, 400)

    const history = await send('/history', 'POST', { year: 2010, title: 'Renovasi', era: '', description: 'Baris 1\nBaris 2' })
    assert.equal(history.status, 201)
    const historyData = (await history.json()).data
    assert.equal(historyData.era, '')
    assert.equal(historyData.order, 0)

    const officer = await send('/officers', 'POST', { name: 'Budi Santoso', role: 'BENDAHARA', active: false })
    assert.equal(officer.status, 201)
    assert.equal((await officer.json()).data.active, false)
  })

  it('menolak bagian yang tidak dikenal dan id yang tidak ada', async () => {
    assert.equal((await send('/unknown', 'POST', { text: 'x' })).status, 404)
    assert.equal((await send('/programs/9999', 'PUT', { title: 'X', description: 'Y' })).status, 404)
  })

  it('createProfileContentRepository memakai mysql2/promise (insertId+SELECT, toBool, affectedRows, reset @app_user_id)', async () => {
    const queries = []
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params })
        if (sql.includes('FROM m_program_masjid')) {
          return [[{ id: 5, judul: 'Usaha Ekonomi', deskripsi: 'UMKM', urutan: 1, aktif: 0 }], []]
        }
        return [[], []]
      },
      async getConnection() {
        return {
          async beginTransaction() {},
          async query(sql, params) {
            queries.push({ sql, params })
            if (sql.startsWith('INSERT INTO m_program_masjid')) {
              return [{ insertId: 9, affectedRows: 1 }, []]
            }
            if (sql.startsWith('SELECT id, judul') && sql.includes('WHERE id = ?')) {
              return [[{ id: params[0], judul: 'Masjid Inklusi', deskripsi: 'Ramah jamaah', urutan: 2, aktif: 1 }], []]
            }
            if (sql.startsWith('UPDATE m_program_masjid') || sql.startsWith('DELETE FROM m_program_masjid')) {
              return [{ affectedRows: 1 }, []]
            }
            return [[], []]
          },
          async commit() {},
          async rollback() {},
          release() {},
        }
      },
    }

    const repo = createProfileContentRepository(mockPool)
    const all = await repo.findAll()
    assert.strictEqual(all.programs[0].active, false)

    const inserted = await repo.insert(
      'programs',
      { title: 'Masjid Inklusi', description: 'Ramah jamaah', order: 2, active: true },
      3
    )
    assert.equal(inserted.id, '9')
    assert.strictEqual(inserted.active, true)

    const updated = await repo.updateById(
      'programs',
      '9',
      { title: 'Masjid Inklusi', description: 'Ramah jamaah', order: 2, active: true },
      3
    )
    assert.equal(updated.id, '9')
    assert.strictEqual(updated.active, true)
    assert.equal(await repo.deleteById('programs', '9', 3), true)

    const sqlTexts = queries.map((q) => q.sql)
    assert.ok(sqlTexts.includes('SET @app_user_id = ?'))
    assert.ok(sqlTexts.includes('SET @app_user_id = NULL'))
    assert.equal(sqlTexts.some((s) => /keu_masjid\.|RETURNING|set_config|\$\d/.test(s)), false)
  })

  it('menyimpan dan membaca cardStyle pengurus lewat m_pengurus.keterangan tanpa DDL baru serta kompatibel data lama', async () => {
    const { encodeOfficerNote, parseOfficerNote } = await import('../src/utils/officerCardStyle.js')
    assert.deepEqual(parseOfficerNote('( Kepala Dukuh )'), { note: '( Kepala Dukuh )', cardStyle: null })
    assert.deepEqual(parseOfficerNote('[[card:lime]]( Kepala Dukuh )'), { note: '( Kepala Dukuh )', cardStyle: 'lime' })
    assert.deepEqual(parseOfficerNote('[[card:white]]'), { note: '', cardStyle: 'white' })
    assert.equal(encodeOfficerNote('  ( Kepala Dukuh )  ', 'lime'), '[[card:lime]]( Kepala Dukuh )')
    assert.equal(encodeOfficerNote('', 'white'), '[[card:white]]')
    assert.equal(encodeOfficerNote('', null), null)

    const invalidStyle = await send('/officers', 'POST', { name: 'Budi', role: 'KETUA', cardStyle: 'blue' })
    assert.equal(invalidStyle.status, 400)
    const tooLongNote = await send('/officers', 'POST', { name: 'Budi', role: 'KETUA', note: 'a'.repeat(131), cardStyle: 'lime' })
    assert.equal(tooLongNote.status, 400)

    const capturedParams = []
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM m_pengurus')) {
          return [[
            { id: 1, nama: 'Jiyamta', jabatan: 'KETUA', keterangan: '[[card:lime]]( Ketua Takmir )', urutan: 1, aktif: 1 },
            { id: 2, nama: 'Tri Warjunadi', jabatan: 'PELINDUNG', keterangan: '( Kepala Dukuh )', urutan: 2, aktif: 1 },
          ], []]
        }
        return [[], []]
      },
      async getConnection() {
        return {
          async beginTransaction() {},
          async query(sql, params) {
            capturedParams.push({ sql, params })
            if (sql.startsWith('INSERT INTO m_pengurus')) return [{ insertId: 11, affectedRows: 1 }, []]
            if (sql.includes('FROM m_pengurus') && sql.includes('WHERE id = ?')) {
              return [[{ id: 11, nama: 'Ardi', jabatan: 'BENDAHARA', keterangan: '[[card:white]]Kas Umum', urutan: 3, aktif: 1 }], []]
            }
            return [[], []]
          },
          async commit() {},
          async rollback() {},
          release() {},
        }
      },
    }
    const repo = createProfileContentRepository(mockPool)
    const all = await repo.findAll()
    assert.equal(all.officers[0].note, '( Ketua Takmir )')
    assert.equal(all.officers[0].cardStyle, 'lime')
    assert.equal(all.officers[1].note, '( Kepala Dukuh )')
    assert.equal(all.officers[1].cardStyle, null)

    const created = await repo.insert('officers', { name: 'Ardi', role: 'BENDAHARA', note: 'Kas Umum', cardStyle: 'white', order: 3, active: true }, 1)
    const insertCall = capturedParams.find((entry) => entry.sql.startsWith('INSERT INTO m_pengurus'))
    assert.equal(insertCall.params[2], '[[card:white]]Kas Umum')
    assert.equal(created.note, 'Kas Umum')
    assert.equal(created.cardStyle, 'white')
  })
})
