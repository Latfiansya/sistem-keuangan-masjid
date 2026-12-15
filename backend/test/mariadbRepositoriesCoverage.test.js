import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  configurePoolConnection,
  resolveSslConfig,
  withDatabaseClient,
  withDatabaseTransaction,
} from '../src/config/database.js'
import { createAdminManagementRepository } from '../src/repositories/adminManagementRepository.js'
import { createAgendaRepository } from '../src/repositories/agendaRepository.js'
import { createFinanceReportRepository } from '../src/repositories/financeReportRepository.js'
import { createInfaqConfirmationRepository } from '../src/repositories/infaqConfirmationRepository.js'
import { createReceiptRepository } from '../src/repositories/receiptRepository.js'
import {
  mapDbErrorToHttpError,
  resolveAuditPenggunaId,
  resolveCategoryColor,
  resolveCategoryDbId,
  toRupiahInteger,
} from '../src/utils/financeMapping.js'

const PG_FORBIDDEN_PATTERN =
  /keu_masjid\.|RETURNING|ILIKE|to_char|AT TIME ZONE|date_trunc|btrim|= ANY\(|ON CONFLICT|EXCLUDED\.|set_config|pg_advisory|hashtext|\$\d|::date|::int|::bigint|AS new/

function createMockPool(handler) {
  const events = []
  const conn = {
    async beginTransaction() {
      events.push({ sql: 'BEGIN', params: [] })
    },
    async commit() {
      events.push({ sql: 'COMMIT', params: [] })
    },
    async rollback() {
      events.push({ sql: 'ROLLBACK', params: [] })
    },
    async query(sql, params = []) {
      events.push({ sql, params })
      if (sql.includes('GET_LOCK')) return [[{ lock_acquired: 1 }], []]
      if (sql.startsWith('SET @app_user_id') || sql.includes('RELEASE_LOCK')) return [[], []]
      return handler(sql, params)
    },
    release() {
      events.push({ sql: 'RELEASE', params: [] })
    },
    destroy() {
      events.push({ sql: 'DESTROY', params: [] })
    },
  }

  return {
    events,
    pool: {
      async getConnection() {
        return conn
      },
      async query(sql, params = []) {
        events.push({ sql, params })
        return handler(sql, params)
      },
    },
  }
}

describe('Cakupan Lanjutan Database Helper, financeMapping, dan Repository MariaDB', () => {
  it('financeMapping menangani resolveAuditPenggunaId (aktif/fallback/503), warna kategori, angka aman, dan error passthrough', async () => {
    assert.equal(resolveCategoryDbId(5), 5)
    assert.equal(resolveCategoryDbId(0), null)
    assert.equal(resolveCategoryDbId(-2), null)
    assert.equal(resolveCategoryDbId(null), null)

    assert.equal(resolveCategoryColor(99, 'Kas Masjid Utama'), 'green')
    assert.equal(resolveCategoryColor(99, 'Renovasi Pembangunan'), 'orange')
    assert.equal(resolveCategoryColor(99, "Kotak Jum'at"), 'blue')
    assert.equal(typeof resolveCategoryColor(10, 'Dana Sosial'), 'string')

    assert.throws(() => toRupiahInteger(1e20, 'Nominal uji'), (err) => err?.status === 500)

    const unknownErr = new Error('galat tak dikenal')
    assert.equal(mapDbErrorToHttpError(unknownErr), unknownErr)
    const saldoCheckErr = mapDbErrorToHttpError({
      errno: 4025,
      sqlMessage: 'Saldo kategori dana "Kas Masjid" tidak boleh negatif.',
    })
    assert.equal(saldoCheckErr.status, 400)
    assert.match(saldoCheckErr.message, /Saldo kategori dana/)

    // resolveAuditPenggunaId: aktif -> fallback nonaktif -> 503 bila kosong
    const idAktif = await resolveAuditPenggunaId({
      async query() {
        return [[{ id: 3 }], []]
      },
    })
    assert.equal(idAktif, 3)

    let call = 0
    const idFallback = await resolveAuditPenggunaId({
      async query() {
        call += 1
        return call === 1 ? [[], []] : [[{ id: 9 }], []]
      },
    })
    assert.equal(idFallback, 9)

    await assert.rejects(
      resolveAuditPenggunaId({
        async query() {
          return [[], []]
        },
      }),
      (err) => err?.status === 503 && err?.code === 'SERVICE_UNAVAILABLE'
    )
  })

  it('database.js menangani opsi objek transaksi, passthrough client, destroy saat reset gagal, dan error callback', async () => {
    assert.equal(resolveSslConfig('mode-lain'), false)

    // withDatabaseClient tanpa getConnection meneruskan objek db langsung
    const directRes = await withDatabaseClient({ marker: 'direct' }, async (client) => client.marker)
    assert.equal(directRes, 'direct')

    // configurePoolConnection saat query mengembalikan error (tanpa melempar uncaught exception)
    const origErr = console.error
    const logged = []
    console.error = (...args) => logged.push(args.join(' '))
    try {
      configurePoolConnection({
        query(_sql, cb) {
          cb(new Error('simulasi gagal init'))
        },
      })
    } finally {
      console.error = origErr
    }
    assert.equal(logged.length, 2)

    // withDatabaseTransaction dengan objek opsi & kegagalan reset @app_user_id memicu conn.destroy()
    let destroyed = false
    let released = false
    const poolWithResetFailure = {
      async getConnection() {
        return {
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          async query(sql) {
            if (sql === 'SET @app_user_id = NULL') {
              throw new Error('koneksi terputus')
            }
            if (sql.includes('GET_LOCK')) return [[{ lock_acquired: 1 }], []]
            return [[], []]
          },
          destroy() {
            destroyed = true
          },
          release() {
            released = true
          },
        }
      },
    }

    const val = await withDatabaseTransaction(
      poolWithResetFailure,
      async () => 'sukses',
      { auditUserId: 4, advisoryLockKey: 'uji.lock', advisoryLockTimeoutSec: 3 }
    )
    assert.equal(val, 'sukses')
    assert.equal(destroyed, true)
    assert.equal(released, false)
  })

  it('financeReportRepository.findFinanceReportForRange menghitung mutasi sebelum periode, transfer, dan hash sandi laporan', async () => {
    const { pool, events } = createMockPool((sql) => {
      if (sql.includes('FROM m_profil_masjid')) return [[{ nama_masjid: 'Masjid Al-Hidayah' }], []]
      if (sql.includes('LAST_DAY(MAX(tanggal))')) {
        return [[{ coverage_start: '2026-01-01', coverage_end: '2026-10-31', latest_month: '2026-10' }], []]
      }
      if (sql.includes('SELECT DISTINCT DATE_FORMAT')) return [[{ month_key: '2026-10' }], []]
      if (sql.includes('FROM m_kategori_dana')) {
        return [[{ id: 1, nama_kategori: 'Kas Masjid', warna: 'purple', saldo_awal: '1000000.00' }], []]
      }
      if (sql.includes('total_masuk')) {
        return [[{ kategori_dana_id: 1, total_masuk: '500000.00', total_keluar: '200000.00' }], []]
      }
      if (sql.includes('total_transfer_masuk')) {
        return [[{ kategori_dana_id: 1, total_transfer_masuk: '100000.00' }], []]
      }
      if (sql.includes('total_transfer_keluar')) {
        return [[{ kategori_dana_id: 1, total_transfer_keluar: '50000.00' }], []]
      }
      if (sql.includes('FROM t_transaksi') && sql.includes('WHERE tanggal >= ?')) {
        return [[
          {
            id: 10,
            kategori_dana_id: 1,
            jenis: 'MASUK',
            uraian: 'Infaq Jumat',
            nominal: '250000.00',
            tanggal: '2026-10-05',
          },
        ], []]
      }
      if (sql.includes('FROM t_transfer_dana t')) return [[], []]
      if (sql.includes('SELECT kode_akses_laporan')) {
        return [[{ kode_akses_laporan: 'scrypt$salt$abcdef' }], []]
      }
      return [[], []]
    })

    const repo = createFinanceReportRepository(pool)
    const report = await repo.findFinanceReportForRange({ startDate: '2026-10-01', endDate: '2026-10-31' })
    // Mutasi sebelumnya: (500000 - 200000) + 100000 - 50000 = 350000
    assert.equal(report.priorMutationsByCategory.get(1)?.net, 350000)
    assert.equal(report.categories[0].color, 'purple')
    assert.equal(report.transactions.length, 1)
    assert.equal(report.transactions[0].amount, 250000)
    assert.equal(await repo.findReportAccessPasswordHash(), 'scrypt$salt$abcdef')
    assert.equal(events.some((e) => PG_FORBIDDEN_PATTERN.test(e.sql)), false)

    // Fallback aman bila skema lama belum memiliki kolom warna pada m_kategori_dana
    const { pool: legacyPool } = createMockPool((sql) => {
      if (sql.includes('FROM m_profil_masjid')) return [[{ nama_masjid: 'Masjid Al-Hidayah' }], []]
      if (sql.includes('LAST_DAY(MAX(tanggal))')) return [[{ coverage_start: null, coverage_end: null, latest_month: null }], []]
      if (sql.includes('SELECT DISTINCT DATE_FORMAT')) return [[], []]
      if (sql.includes('FROM m_kategori_dana') && sql.includes('warna')) {
        throw Object.assign(new Error("Unknown column 'warna'"), { errno: 1054, code: 'ER_BAD_FIELD_ERROR' })
      }
      if (sql.includes('FROM m_kategori_dana')) {
        return [[{ id: 1, nama_kategori: 'Kas Masjid', saldo_awal: '0.00' }], []]
      }
      return [[], []]
    })
    const legacyMeta = await createFinanceReportRepository(legacyPool).findFinanceReportMetadata()
    assert.equal(legacyMeta.categories[0].color, 'green')
  })

  it('infaqConfirmationRepository menjalankan verifyConfirmationById (atomik & 409) dan markUnverifiedById', async () => {
    let currentStatus = 'menunggu'
    const { pool, events } = createMockPool((sql) => {
      if (sql.includes('FROM t_konfirmasi_infaq') && sql.includes('FOR UPDATE')) {
        return [[
          {
            id: 21,
            kode_referensi: 'INF-20261203-01',
            nama_pemberi: 'Budi',
            nomor_whatsapp: '628123456789',
            nominal_dilaporkan: '300000.00',
            catatan: '[Metode: QRIS]\nInfaq',
            status: currentStatus,
            created_date_wib: '2026-12-03',
          },
        ], []]
      }
      if (sql.includes('FROM m_kategori_dana')) return [[{ id: 1, nama_kategori: 'Kas Masjid' }], []]
      if (sql.startsWith('INSERT INTO t_transaksi')) return [{ insertId: 501, affectedRows: 1 }, []]
      if (sql.includes('FROM t_transaksi') && sql.includes('WHERE id = ?')) {
        return [[
          {
            id: 501,
            kategori_dana_id: 1,
            jenis: 'MASUK',
            uraian: 'Infaq dari Budi',
            nominal: '300000.00',
            keterangan: 'Ref: INF-20261203-01',
            tanggal: '2026-12-03',
          },
        ], []]
      }
      if (sql.includes('SELECT no_kwitansi FROM t_kwitansi')) return [[], []]
      if (sql.startsWith('INSERT INTO t_kwitansi')) return [{ insertId: 88, affectedRows: 1 }, []]
      if (sql.includes('FROM t_kwitansi k')) {
        return [[
          {
            id: 88,
            no_kwitansi: '1',
            jenis: 'pemasukan',
            telah_terima_dari: 'Budi',
            untuk_pembayaran: 'Infaq dari Budi',
            metode_pembayaran: 'QRIS',
            created_by_nama: 'Admin',
            created_at: '2026-12-03T10:00:00',
            dibatalkan_at: null,
            transaksi_id: 501,
            tanggal: '2026-12-03',
            nominal: '300000.00',
            kategori_dana_id: 1,
            nama_kategori: 'Kas Masjid',
          },
        ], []]
      }
      if (sql.startsWith('UPDATE t_konfirmasi_infaq')) {
        if (sql.includes("status = 'terverifikasi'")) currentStatus = 'terverifikasi'
        if (sql.includes("status = 'belum_terverifikasi'")) currentStatus = 'belum_terverifikasi'
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_konfirmasi_infaq ki')) {
        return [[
          {
            id: 21,
            kode_referensi: 'INF-20261203-01',
            nama_pemberi: 'Budi',
            nomor_whatsapp: '628123456789',
            nominal_dilaporkan: '300000.00',
            catatan: '[Metode: QRIS]\nInfaq',
            status: currentStatus,
            nominal_terverifikasi: currentStatus === 'terverifikasi' ? '300000.00' : null,
            kategori_dana_id: currentStatus === 'terverifikasi' ? 1 : null,
            nama_kategori: currentStatus === 'terverifikasi' ? 'Kas Masjid' : null,
            transaksi_id: currentStatus === 'terverifikasi' ? 501 : null,
            kwitansi_id: currentStatus === 'terverifikasi' ? 88 : null,
            no_kwitansi: currentStatus === 'terverifikasi' ? '1' : null,
            catatan_admin: 'OK',
            verified_by: currentStatus === 'terverifikasi' ? 1 : null,
            verified_by_nama: currentStatus === 'terverifikasi' ? 'Admin' : null,
            verified_at: currentStatus === 'terverifikasi' ? '2026-12-03T10:00:00' : null,
            created_at: '2026-12-03T09:00:00',
            created_date_wib: '2026-12-03',
          },
        ], []]
      }
      return [[], []]
    })

    const repo = createInfaqConfirmationRepository(pool)

    // 1) Tandai belum terverifikasi
    const unverified = await repo.markUnverifiedById('21', { adminNote: 'Cek ulang' }, 1)
    assert.equal(unverified.status, 'belum_terverifikasi')

    // 2) Verifikasi atomik -> t_transaksi + t_kwitansi + t_konfirmasi_infaq
    const verified = await repo.verifyConfirmationById(
      '21',
      {
        verifiedAmount: 300000,
        categoryId: 'mosque',
        adminNote: 'OK',
        buildVerifiedEntries: () => ({
          transactionDescription: 'Infaq dari Budi',
          transactionNotes: 'Ref: INF-20261203-01',
          receiptPayer: 'Budi',
          receiptMethod: 'QRIS',
        }),
      },
      1
    )
    assert.equal(verified.confirmation.status, 'terverifikasi')
    assert.equal(verified.transaction.id, '501')
    assert.equal(verified.receipt.id, '88')

    // 3) Verifikasi ulang atau markUnverified pada status terverifikasi -> 409 CONFLICT
    await assert.rejects(
      repo.verifyConfirmationById('21', { verifiedAmount: 300000, categoryId: 'mosque', buildVerifiedEntries: () => ({}) }, 1),
      (err) => err?.status === 409
    )
    await assert.rejects(
      repo.markUnverifiedById('21', { adminNote: 'Batal' }, 1),
      (err) => err?.status === 409
    )
    assert.equal(events.some((e) => PG_FORBIDDEN_PATTERN.test(e.sql)), false)
  })

  it('receiptRepository menjalankan findAll, update, dan cancelById (termasuk tolak 409 jika sudah dibatalkan)', async () => {
    let cancelledAt = null
    const { pool, events } = createMockPool((sql) => {
      if (sql.includes('FOR UPDATE')) {
        return [[{ id: 33, jenis: 'pemasukan', transaksi_id: null, dibatalkan_at: cancelledAt }], []]
      }
      if (sql.startsWith('UPDATE t_kwitansi')) {
        if (sql.includes('dibatalkan_at = CURRENT_TIMESTAMP')) cancelledAt = '2026-12-03T11:00:00'
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_kwitansi k')) {
        return [[
          {
            id: 33,
            no_kwitansi: '33',
            jenis: 'pemasukan',
            telah_terima_dari: 'Ahmad',
            untuk_pembayaran: 'Infaq Rutin',
            metode_pembayaran: 'Tunai',
            created_by_nama: 'Admin',
            created_at: '2026-12-03T08:00:00',
            dibatalkan_at: cancelledAt,
            transaksi_id: null,
            tanggal: '2026-12-03',
            nominal: '125000.00',
            kategori_dana_id: null,
            nama_kategori: null,
          },
        ], []]
      }
      return [[], []]
    })

    const repo = createReceiptRepository(pool)
    assert.equal((await repo.findAll()).length, 1)

    const updated = await repo.update(
      '33',
      { type: 'pemasukan', payer: 'Ahmad', purpose: 'Infaq Rutin', method: 'Tunai', amount: 125000, date: '2026-12-03' },
      1
    )
    assert.equal(updated.status, 'Aktif')

    const cancelled = await repo.cancelById('33', 1)
    assert.equal(cancelled.receipt.status, 'Dibatalkan')

    await assert.rejects(
      repo.update('33', { payer: 'A', purpose: 'B', method: 'Tunai', amount: 1000, date: '2026-12-03' }, 1),
      (err) => err?.status === 409
    )
    assert.equal(events.some((e) => PG_FORBIDDEN_PATTERN.test(e.sql)), false)
  })

  it('adminManagementRepository menjalankan CRUD akun (findAccounts, insert, update, status, duplikat 1062)', async () => {
    const accountRow = {
      id: 4,
      nama: 'Bendahara Baru',
      email: 'bendahara@masjid.id',
      role: 'Admin',
      status: 'Aktif',
      created_date: '2026-12-03',
    }
    const { pool, events } = createMockPool((sql, params) => {
      if (sql.startsWith('INSERT INTO m_pengguna')) {
        if (params[1] === 'duplikat@masjid.id') {
          const err = new Error('Duplicate entry')
          err.errno = 1062
          throw err
        }
        return [{ insertId: 4, affectedRows: 1 }, []]
      }
      if (sql.startsWith('UPDATE m_pengguna')) return [{ affectedRows: 1 }, []]
      if (sql.includes('FROM m_pengguna')) return [[accountRow], []]
      if (sql.includes('FROM m_pengaturan_website')) return [[], []]
      return [[], []]
    })

    const repo = createAdminManagementRepository(pool)
    assert.equal((await repo.findAccounts()).length, 1)
    assert.equal((await repo.findAccountById('4')).email, 'bendahara@masjid.id')
    assert.equal(await repo.findAccountById('bukan-angka'), null)

    const inserted = await repo.insertAccount(
      { name: 'Bendahara Baru', email: 'bendahara@masjid.id', passwordHash: '$2b$12$x', role: 'Admin', active: true },
      1
    )
    assert.equal(inserted.initials, 'BB')

    await assert.rejects(
      repo.insertAccount(
        { name: 'Dup', email: 'duplikat@masjid.id', passwordHash: '$2b$12$x', role: 'Admin', active: true },
        1
      ),
      (err) => err?.status === 400 && /terdaftar/.test(err.message)
    )

    const updated = await repo.updateAccountById(
      '4',
      { name: 'Bendahara Baru', email: 'bendahara@masjid.id', role: 'Admin', active: true },
      1
    )
    assert.equal(updated.id, '4')
    assert.equal((await repo.updateAccountStatusById('4', true, 1)).active, true)

    // Fallback saat m_pengaturan_website belum memiliki baris id=1
    const fallbackStatus = await repo.findReportAccessStatus()
    assert.equal(fallbackStatus.active, false)
    assert.equal(fallbackStatus.publicReportEnabled, true)
    assert.equal(events.some((e) => PG_FORBIDDEN_PATTERN.test(e.sql)), false)
  })

  it('agendaRepository menjalankan findPublicAgenda, findAdminAgenda, insert, update, delete, dan duplikat 1062 pada MariaDB', async () => {
    const agendaRow = {
      id: 7,
      nama_kegiatan: 'Kajian Ba’da Maghrib',
      frekuensi: 'Mingguan',
      waktu_pelaksanaan: 'Setiap Kamis',
      keterangan: 'Terbuka untuk jamaah',
      urutan: 1,
      aktif: 1,
    }
    const { pool, events } = createMockPool((sql, params) => {
      if (sql.startsWith('INSERT INTO m_agenda')) {
        if (params[0] === 'Duplikat') {
          const err = new Error('Duplicate entry')
          err.errno = 1062
          throw err
        }
        return [{ insertId: 7, affectedRows: 1 }, []]
      }
      if (sql.startsWith('UPDATE m_agenda')) return [{ affectedRows: 1 }, []]
      if (sql.startsWith('DELETE FROM m_agenda')) return [{ affectedRows: 1 }, []]
      if (sql.includes('FROM m_agenda')) return [[agendaRow], []]
      return [[], []]
    })

    const repo = createAgendaRepository(pool)
    const pub = await repo.findPublicAgenda()
    assert.equal(pub.groups[0].items.length, 1)
    const adm = await repo.findAdminAgenda()
    assert.equal(adm.groups[0].items[0].active, true)
    assert.equal((await repo.findAgendaById('7')).id, '7')
    assert.equal(await repo.findAgendaById('abc'), null)

    const created = await repo.insertAgenda(
      { name: 'Kajian Ba’da Maghrib', frekuensi: 'Mingguan', schedule: 'Setiap Kamis', description: '', order: 1, active: true },
      1
    )
    assert.equal(created.id, '7')

    await assert.rejects(
      repo.insertAgenda({ name: 'Duplikat', frekuensi: 'Mingguan', schedule: 'A', description: '', order: 1, active: true }, 1),
      (err) => err?.status === 400 && /sudah terdaftar/.test(err.message)
    )

    const updated = await repo.updateAgendaById(
      '7',
      { name: 'Kajian Ba’da Maghrib', frekuensi: 'Mingguan', schedule: 'Setiap Kamis', description: '', order: 1, active: true },
      1
    )
    assert.equal(updated.id, '7')
    assert.equal(await repo.deleteAgendaById('7', 1), true)
    assert.equal(events.some((e) => PG_FORBIDDEN_PATTERN.test(e.sql)), false)
  })
})
