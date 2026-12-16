import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { createFileRepository } from '../src/repositories/fileRepository.js'
import { detectImageMime } from '../src/utils/imageFile.js'
import { createTestRepositories } from './helpers/testRepositories.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64')
const WEBP = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64')
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

function buildPaddedValidPng(extraBytes) {
  const head = PNG.subarray(0, PNG.length - 12)
  const iend = PNG.subarray(PNG.length - 12)
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(extraBytes, 0)
  return Buffer.concat([head, lenBuf, Buffer.from('tEXt'), Buffer.alloc(extraBytes, 0x41), Buffer.alloc(4), iend])
}

describe('Unggah dan penyajian berkas gambar (/api/admin/files, /api/public/files/:target/:hash)', () => {
  let server
  let origin

  const upload = (target, body, contentType) =>
    fetch(`${origin}/api/admin/files/${target}`, { method: 'PUT', headers: { 'Content-Type': contentType }, body })

  before(async () => {
    const app = createApp({ repositories: createTestRepositories() })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    origin = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('mengenali PNG, JPEG, dan WebP dari tanda tangan biner', () => {
    assert.equal(detectImageMime(PNG), 'image/png')
    assert.equal(detectImageMime(JPEG), 'image/jpeg')
    assert.equal(detectImageMime(WEBP), 'image/webp')
    assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null)
    assert.equal(detectImageMime(Buffer.alloc(4)), null)
  })

  it('PUT menyimpan berkas dengan URL berbasis hash lalu GET publik menyajikan isi dengan header cache dan ETag', async () => {
    const res = await upload('qris', PNG, 'image/png')
    assert.equal(res.status, 201)
    const { data } = await res.json()
    assert.equal(data.path, `/api/public/files/qris/${sha256(PNG)}`)
    assert.equal(data.mimeType, 'image/png')
    assert.equal(data.size, PNG.length)

    const file = await fetch(`${origin}${data.path}`)
    assert.equal(file.status, 200)
    assert.equal(file.headers.get('content-type'), 'image/png')
    assert.match(file.headers.get('cache-control'), /immutable/)
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG)

    const cached = await fetch(`${origin}${data.path}`, { headers: { 'If-None-Match': file.headers.get('etag') } })
    assert.equal(cached.status, 304)
  })

  it('mengganti berkas membuat URL lama tidak berlaku dan DELETE mengosongkannya', async () => {
    const first = (await (await upload('logo', JPEG, 'image/jpeg')).json()).data
    const second = (await (await upload('logo', WEBP, 'image/webp')).json()).data
    assert.notEqual(first.path, second.path)
    assert.equal((await fetch(`${origin}${first.path}`)).status, 404)
    assert.equal((await fetch(`${origin}${second.path}`)).status, 200)

    const removed = await fetch(`${origin}/api/admin/files/logo`, { method: 'DELETE' })
    assert.equal(removed.status, 200)
    assert.deepEqual((await removed.json()).data, { path: null })
    assert.equal((await fetch(`${origin}${second.path}`)).status, 404)
  })

  it('menolak format, isi palsu, berkas kosong, ukuran berlebih, target, dan hash tidak dikenal', async () => {
    assert.equal((await upload('qris', Buffer.from('<svg/>'), 'image/svg+xml')).status, 415)
    assert.equal((await upload('qris', JPEG, 'image/png')).status, 415)
    assert.equal((await upload('qris', Buffer.from('bukan gambar sama sekali'), 'image/png')).status, 415)
    assert.equal((await upload('qris', Buffer.alloc(0), 'image/png')).status, 400)
    const tooBigForQris = buildPaddedValidPng(2 * 1024 * 1024)
    assert.equal((await upload('qris', tooBigForQris, 'image/png')).status, 413)
    assert.equal((await upload('masjid-photo', tooBigForQris, 'image/png')).status, 201)
    const overLimit = buildPaddedValidPng(5 * 1024 * 1024)
    assert.equal((await upload('masjid-photo', overLimit, 'image/png')).status, 413)
    assert.equal((await upload('avatar', PNG, 'image/png')).status, 404)
    assert.equal((await fetch(`${origin}/api/public/files/qris/abc`)).status, 404)
    assert.equal((await fetch(`${origin}/api/public/files/qris/${'0'.repeat(64)}`)).status, 404)
    assert.equal((await fetch(`${origin}/api/public/files/avatar/${'0'.repeat(64)}`)).status, 404)
    assert.equal((await fetch(`${origin}/api/public/files/99999`)).status, 404)
  })

  it('createFileRepository memakai mysql2/promise (affectedRows, Buffer, tanpa prefiks keu_masjid., reset @app_user_id)', async () => {
    const queries = []
    const hash = sha256(PNG)
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params })
        return [[{ content: PNG, mime_type: 'image/png' }], []]
      },
      async getConnection() {
        return {
          async beginTransaction() {},
          async query(sql, params) {
            queries.push({ sql, params })
            if (sql.startsWith('UPDATE m_pengaturan_website')) {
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

    const repo = createFileRepository(mockPool)
    const saved = await repo.saveForTarget('qris', { mimeType: 'image/png', content: PNG, sha256: hash }, 2)
    assert.equal(saved.path, `/api/public/files/qris/${hash}`)
    const fetched = await repo.findByTargetAndHash('qris', hash)
    assert.equal(fetched.size, PNG.length)
    assert.deepEqual(fetched.content, PNG)
    const removed = await repo.removeForTarget('qris', 2)
    assert.deepEqual(removed, { path: null })

    const sqlTexts = queries.map((q) => q.sql)
    assert.ok(sqlTexts.includes('SET @app_user_id = ?'))
    assert.ok(sqlTexts.includes('SET @app_user_id = NULL'))
    assert.equal(sqlTexts.some((s) => /keu_masjid\.|set_config|\$\d/.test(s)), false)
  })
})
