import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAdminFinanceRepository } from '../src/repositories/adminFinanceRepository.js'
import { createAdminManagementRepository } from '../src/repositories/adminManagementRepository.js'
import { createFinanceReportRepository } from '../src/repositories/financeReportRepository.js'
import {
  INFAQ_REFERENCE_LOCK_KEY,
  createInfaqConfirmationRepository,
} from '../src/repositories/infaqConfirmationRepository.js'
import {
  RECEIPT_NUMBER_LOCK_KEY,
  createReceiptRepository,
} from '../src/repositories/receiptRepository.js'
import { createTransferRepository } from '../src/repositories/transferRepository.js'

const PG_FORBIDDEN_PATTERN =
  /keu_masjid\.|RETURNING|ILIKE|to_char|AT TIME ZONE|date_trunc|btrim|= ANY\(|ON CONFLICT|EXCLUDED\.|set_config|pg_advisory|hashtext|\$\d|::date|::int|::bigint|AS new/

function createMockMysqlPool(handler) {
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
      if (sql.includes('GET_LOCK')) {
        return [[{ lock_acquired: 1 }], []]
      }
      if (sql.startsWith('SET @app_user_id') || sql.includes('RELEASE_LOCK')) {
        return [[], []]
      }
      return handler(sql, params)
    },
    release() {
      events.push({ sql: 'RELEASE', params: [] })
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

describe('Repository Fase 3 MariaDB (mysql2/promise)', () => {
  it('financeReportRepository memakai DATE_FORMAT/LAST_DAY dan toBool untuk laporan_publik_aktif (TINYINT(1))', async () => {
    let publicFlag = 0
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('FROM m_profil_masjid')) {
        return [[{ nama_masjid: 'Masjid Al-Hidayah' }], []]
      }
      if (sql.includes('LAST_DAY(MAX(tanggal))')) {
        return [[{ coverage_start: '2026-01-01', coverage_end: '2026-10-31', latest_month: '2026-10' }], []]
      }
      if (sql.includes('SELECT DISTINCT DATE_FORMAT')) {
        return [[{ month_key: '2026-10' }], []]
      }
      if (sql.includes('FROM m_kategori_dana')) {
        return [[{ id: 1, nama_kategori: 'Kas Masjid', saldo_awal: '1000000.00' }], []]
      }
      if (sql.includes('SELECT laporan_publik_aktif')) {
        return [[{ laporan_publik_aktif: publicFlag }], []]
      }
      return [[], []]
    })

    const repo = createFinanceReportRepository(pool)
    const meta = await repo.findFinanceReportMetadata()
    assert.deepEqual(meta.coverage, { startDate: '2026-01-01', endDate: '2026-10-31' })
    assert.equal(meta.categories[0].openingBalance, 1000000)

    assert.equal(await repo.findPublicReportEnabled(), false)
    publicFlag = 1
    assert.equal(await repo.findPublicReportEnabled(), true)

    const sqlTexts = events.map((e) => e.sql)
    assert.equal(sqlTexts.some((sql) => PG_FORBIDDEN_PATTERN.test(sql)), false)
  })

  it('transferRepository memakai IN (?, ?) dinamis, insertId + SELECT, dan affectedRows', async () => {
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('FROM m_kategori_dana WHERE id IN')) {
        return [[{ id: 1 }, { id: 2 }], []]
      }
      if (sql.startsWith('INSERT INTO t_transfer_dana')) {
        return [{ insertId: 45, affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_transfer_dana t') && sql.includes('WHERE t.id = ?')) {
        return [[
          {
            id: 45,
            tanggal: '2026-10-20',
            kategori_dana_asal_id: 1,
            asal_nama: 'Kas Masjid',
            kategori_dana_tujuan_id: 2,
            tujuan_nama: 'Pembangunan',
            nominal: '500000.00',
            keterangan: 'Alokasi renovasi',
            created_by_nama: 'Bendahara',
          },
        ], []]
      }
      if (sql.startsWith('DELETE FROM t_transfer_dana')) {
        return [{ affectedRows: 1 }, []]
      }
      return [[], []]
    })

    const repo = createTransferRepository(pool)
    const created = await repo.insert(
      {
        fromCategoryId: 'mosque',
        toCategoryId: 'maintenance',
        amount: 500000,
        date: '2026-10-20',
        note: 'Alokasi renovasi',
      },
      2
    )
    assert.equal(created.id, '45')
    assert.equal(created.amount, 500000)

    // Guard saat kategori asal dan tujuan sama
    await assert.rejects(
      repo.insert({ fromCategoryId: 'mosque', toCategoryId: 'mosque', amount: 10000, date: '2026-10-20' }, 2),
      (err) => err?.status === 400
    )

    assert.equal(await repo.deleteById('45', 2), true)

    const sqlTexts = events.map((e) => e.sql)
    assert.ok(sqlTexts.some((sql) => sql.includes('WHERE id IN (?, ?) AND aktif = 1')))
    assert.equal(sqlTexts.some((sql) => PG_FORBIDDEN_PATTERN.test(sql)), false)
  })

  it('receiptRepository memakai GET_LOCK sebelum BEGIN, RELEASE_LOCK di finally, CONVERT_TZ +07:00, dan memetakan 1062 -> 409', async () => {
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('SELECT no_kwitansi FROM t_kwitansi')) {
        return [[{ no_kwitansi: '202610-001' }], []]
      }
      if (sql.startsWith('INSERT INTO t_kwitansi')) {
        return [{ insertId: 91, affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_kwitansi k') && sql.includes('WHERE k.id = ?')) {
        return [[
          {
            id: 91,
            no_kwitansi: '202610-002',
            jenis: 'pemasukan',
            telah_terima_dari: 'Budi',
            untuk_pembayaran: 'Infaq',
            metode_pembayaran: 'Tunai',
            created_by_nama: 'Admin',
            created_at: '2026-10-20T10:15:30',
            dibatalkan_at: null,
            transaksi_id: null,
            tanggal: '2026-10-20',
            nominal: '100000.00',
            kategori_dana_id: null,
            nama_kategori: null,
          },
        ], []]
      }
      return [[], []]
    })

    const repo = createReceiptRepository(pool)
    const created = await repo.create(
      {
        type: 'pemasukan',
        payer: 'Budi',
        purpose: 'Infaq',
        method: 'Tunai',
        amount: 100000,
        date: '2026-10-20',
      },
      1
    )
    assert.equal(created.id, '91')
    assert.equal(created.createdAt, '2026-10-20T10:15:30')

    const lockIdx = events.findIndex((e) => e.sql.includes('GET_LOCK') && e.params[0] === RECEIPT_NUMBER_LOCK_KEY)
    const beginIdx = events.findIndex((e) => e.sql === 'BEGIN')
    const commitIdx = events.findIndex((e) => e.sql === 'COMMIT')
    const releaseLockIdx = events.findIndex(
      (e) => e.sql.includes('RELEASE_LOCK') && e.params[0] === RECEIPT_NUMBER_LOCK_KEY
    )
    assert.ok(lockIdx >= 0 && lockIdx < beginIdx)
    assert.ok(commitIdx < releaseLockIdx)

    const sqlTexts = events.map((e) => e.sql)
    assert.ok(sqlTexts.some((sql) => sql.includes("CONVERT_TZ(k.created_at, '+00:00', '+07:00')")))
    assert.ok(sqlTexts.some((sql) => sql.includes("'%Y-%m-%dT%H:%i:%s'")))
    assert.equal(sqlTexts.some((sql) => PG_FORBIDDEN_PATTERN.test(sql)), false)

    // Simulasi duplikasi nomor kwitansi (MariaDB errno 1062) -> 409 CONFLICT
    const dupMock = createMockMysqlPool((sql) => {
      if (sql.startsWith('INSERT INTO t_kwitansi')) {
        const err = new Error('Duplicate entry')
        err.errno = 1062
        err.code = 'ER_DUP_ENTRY'
        throw err
      }
      return [[], []]
    })
    const dupRepo = createReceiptRepository(dupMock.pool)
    await assert.rejects(
      dupRepo.create({ payer: 'X', purpose: 'Y', method: 'Tunai', amount: 1000, date: '2026-10-20' }, 1),
      (err) => err?.status === 409 && err?.code === 'CONFLICT'
    )
  })

  it('infaqConfirmationRepository menormalisasi TINYINT(1), memakai GET_LOCK harian & kwitansi, dan memetakan 1062 + sqlMessage', async () => {
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('FROM m_pengaturan_website')) {
        return [[
          {
            telepon: '081252155394',
            konfirmasi_wa_aktif: 0,
            template_wa_konfirmasi: 'Halo',
            template_wa_terverifikasi: 'OK',
            template_wa_belum_terverifikasi: 'Belum',
          },
        ], []]
      }
      if (sql.includes('SELECT kode_referensi')) {
        return [[], []]
      }
      if (sql.startsWith('INSERT INTO t_konfirmasi_infaq')) {
        return [{ insertId: 12, affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_konfirmasi_infaq ki')) {
        return [[
          {
            id: 12,
            kode_referensi: 'INF-20261202-01',
            nama_pemberi: 'Ahmad',
            nomor_whatsapp: '628123456789',
            nominal_dilaporkan: '200000.00',
            catatan: '[Metode: QRIS]\nInfaq',
            status: 'menunggu',
            nominal_terverifikasi: null,
            kategori_dana_id: null,
            nama_kategori: null,
            transaksi_id: null,
            kwitansi_id: null,
            no_kwitansi: null,
            catatan_admin: null,
            verified_by: null,
            verified_by_nama: null,
            verified_at: null,
            created_at: '2026-12-02T09:00:00',
            created_date_wib: '2026-12-02',
          },
        ], []]
      }
      if (sql.includes('GROUP BY status')) {
        return [[{ status: 'menunggu', total: 1 }], []]
      }
      return [[], []]
    })

    const repo = createInfaqConfirmationRepository(pool)
    const waCfg = await repo.getWhatsappConfig()
    // TINYINT(1) 0 tidak boleh bocor menjadi true!
    assert.equal(waCfg.whatsappEnabled, false)

    const created = await repo.createConfirmation({
      donorName: 'Ahmad',
      isAnonymous: false,
      whatsappNumber: '628123456789',
      claimedAmount: 200000,
      paymentMethod: 'QRIS',
      note: 'Infaq',
    })
    assert.equal(created.id, '12')
    assert.ok(events.some((e) => e.sql.includes('GET_LOCK') && e.params[0] === INFAQ_REFERENCE_LOCK_KEY))
    assert.ok(events.some((e) => e.sql.includes('RELEASE_LOCK') && e.params[0] === INFAQ_REFERENCE_LOCK_KEY))

    await repo.listConfirmations({ status: 'menunggu', search: 'Ahmad' })
    const searchQuery = events.find((e) => e.sql.includes('ki.kode_referensi LIKE ?'))
    assert.ok(searchQuery)
    assert.equal(searchQuery.params.length, 6)

    // Simulasi bentrok uq_t_konfirmasi_infaq_kode (errno 1062 + sqlMessage) -> 409 CONFLICT
    const dupMock = createMockMysqlPool((sql) => {
      if (sql.startsWith('INSERT INTO t_konfirmasi_infaq')) {
        const err = new Error('Duplicate entry')
        err.errno = 1062
        err.sqlMessage = "Duplicate entry 'INF-20261202-01' for key 'uq_t_konfirmasi_infaq_kode'"
        throw err
      }
      return [[], []]
    })
    await assert.rejects(
      createInfaqConfirmationRepository(dupMock.pool).createConfirmation({
        donorName: 'A',
        isAnonymous: false,
        whatsappNumber: '628123456789',
        claimedAmount: 50000,
        paymentMethod: 'QRIS',
        note: '',
      }),
      (err) => err?.status === 409 && err?.code === 'CONFLICT'
    )

    const sqlTexts = events.map((e) => e.sql)
    assert.equal(sqlTexts.some((sql) => PG_FORBIDDEN_PATTERN.test(sql)), false)
  })

  it('adminManagementRepository memakai ON DUPLICATE KEY UPDATE VALUES(...), %H:%i, toBool, dan errno 1451 -> 400', async () => {
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('FROM m_pengguna') && sql.includes('WHERE email = ?')) {
        return [[{ id: 1, nama: 'Super Admin', email: 'admin@masjid.id', password: 'hash', role: 'Super Admin', status: 'Aktif' }], []]
      }
      if (sql.startsWith('INSERT INTO m_pengaturan_website')) {
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('FROM m_pengaturan_website')) {
        return [[
          {
            has_code: 1,
            laporan_publik_aktif: 0,
            changed_date: '2026-12-02',
            changed_time: '09:45',
            changed_by: 'Super Admin',
          },
        ], []]
      }
      if (sql.includes('FROM t_activity_log l')) {
        return [[
          {
            id: 5,
            date: '2026-12-02',
            time: '09:45',
            admin: 'Super Admin',
            module: 'Keuangan',
            db_type: 'Tambah',
            title: 'Menambah transaksi',
          },
        ], []]
      }
      if (sql.includes('COUNT(*) AS total_count FROM t_activity_log')) {
        return [[{ total_count: 1 }], []]
      }
      if (sql.startsWith('DELETE FROM m_pengguna')) {
        const err = new Error('Cannot delete parent row')
        err.errno = 1451
        err.code = 'ER_ROW_IS_REFERENCED_2'
        err.sqlMessage = 'FOREIGN KEY (`verified_by`) REFERENCES `m_pengguna` (`id`) fk_t_konfirmasi_infaq_verified_by'
        throw err
      }
      return [[], []]
    })

    const repo = createAdminManagementRepository(pool)
    const user = await repo.findUserForLoginByEmail('admin@masjid.id')
    assert.equal(user.id, 1)

    const saved = await repo.saveReportAccessCode({ codeHash: 'scrypt$abc', publicReportEnabled: false }, 1)
    assert.equal(saved.active, true)
    assert.equal(saved.publicReportEnabled, false)
    assert.equal(saved.changedTime, '09:45')

    const logs = await repo.findActivityLogs({ date: '2026-12-02', query: 'transaksi', limit: 20 })
    assert.equal(logs.activities.length, 1)
    assert.equal(logs.activities[0].time, '09:45')

    // FK ON DELETE RESTRICT (termasuk fk_t_konfirmasi_infaq_verified_by) -> 400 BAD_REQUEST, bukan 500
    await assert.rejects(
      repo.deleteAccountById('1', 1),
      (err) => err?.status === 400 && err?.code === 'BAD_REQUEST' && /riwayat aktivitas/.test(err.message)
    )

    const sqlTexts = events.map((e) => e.sql)
    assert.ok(sqlTexts.some((sql) => sql.includes('ON DUPLICATE KEY UPDATE') && sql.includes('VALUES(kode_akses_laporan)')))
    assert.ok(sqlTexts.some((sql) => sql.includes("'%H:%i'")))
    assert.equal(sqlTexts.some((sql) => PG_FORBIDDEN_PATTERN.test(sql)), false)
  })

  it('adminFinanceRepository.insertTransaction dengan createReceipt=true memakai GET_LOCK kwitansi di sekitar transaksi', async () => {
    const { pool, events } = createMockMysqlPool((sql) => {
      if (sql.includes('FROM m_kategori_dana')) {
        return [[{ id: 1, nama_kategori: 'Kas Masjid' }], []]
      }
      if (sql.startsWith('INSERT INTO t_transaksi')) {
        return [{ insertId: 101, affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_transaksi') && sql.includes('WHERE id = ?')) {
        return [[
          {
            id: 101,
            kategori_dana_id: 1,
            jenis: 'MASUK',
            uraian: 'Infaq Jumat',
            nominal: '150000.00',
            keterangan: null,
            tanggal: '2026-10-20',
          },
        ], []]
      }
      if (sql.includes('SELECT no_kwitansi FROM t_kwitansi')) {
        return [[], []]
      }
      if (sql.startsWith('INSERT INTO t_kwitansi')) {
        return [{ insertId: 55, affectedRows: 1 }, []]
      }
      if (sql.includes('FROM t_kwitansi k') && sql.includes('WHERE k.id = ?')) {
        return [[
          {
            id: 55,
            no_kwitansi: '202610-001',
            jenis: 'pemasukan',
            telah_terima_dari: 'Hamba Allah',
            untuk_pembayaran: 'Infaq Jumat',
            metode_pembayaran: 'Tunai',
            created_by_nama: 'Admin',
            created_at: '2026-10-20T12:00:00',
            dibatalkan_at: null,
            transaksi_id: 101,
            tanggal: '2026-10-20',
            nominal: '150000.00',
            kategori_dana_id: 1,
            nama_kategori: 'Kas Masjid',
          },
        ], []]
      }
      return [[], []]
    })

    const repo = createAdminFinanceRepository(pool)
    const result = await repo.insertTransaction(
      {
        categoryId: 'mosque',
        type: 'income',
        description: 'Infaq Jumat',
        amount: 150000,
        date: '2026-10-20',
        createReceipt: true,
      },
      1
    )
    assert.equal(result.id, '101')
    assert.equal(result.receipt.id, '55')

    const lockIdx = events.findIndex((e) => e.sql.includes('GET_LOCK') && e.params[0] === RECEIPT_NUMBER_LOCK_KEY)
    const beginIdx = events.findIndex((e) => e.sql === 'BEGIN')
    const commitIdx = events.findIndex((e) => e.sql === 'COMMIT')
    const releaseIdx = events.findIndex((e) => e.sql.includes('RELEASE_LOCK') && e.params[0] === RECEIPT_NUMBER_LOCK_KEY)
    assert.ok(lockIdx >= 0 && lockIdx < beginIdx)
    assert.ok(commitIdx < releaseIdx)
  })
})
