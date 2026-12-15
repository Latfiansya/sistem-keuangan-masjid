import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { createAdminFinanceRepository } from '../src/repositories/adminFinanceRepository.js'
import { createTestRepositories } from './helpers/testRepositories.js'

describe('Endpoint keuangan, kategori, dan transaksi pengurus (/api/admin)', () => {
  let server
  let baseUrl

  before(async () => {
    const app = createApp({ repositories: createTestRepositories() })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    const address = server.address()
    baseUrl = `http://127.0.0.1:${address.port}/api/admin`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('GET /api/admin/dashboard mengembalikan ringkasan saldo, kategori, dan 5 transaksi terbaru', async () => {
    const response = await fetch(`${baseUrl}/dashboard`)
    assert.equal(response.status, 200)

    const body = await response.json()
    assert.equal(body.success, true)
    assert.equal(body.data.updatedDate, '2026-10-20')
    assert.equal(body.data.categories.length, 3)
    assert.deepEqual(body.data.totals, {
      openingBalance: 16864200,
      income: 1791500,
      expense: 1427500,
      closingBalance: 17228200,
    })
    assert.equal(body.data.recentTransactions.length, 5)
  })

  it('GET /api/admin/finance/report mengembalikan transaksi dan rekap bulanan dari repository', async () => {
    const response = await fetch(`${baseUrl}/finance/report`)
    assert.equal(response.status, 200)

    const body = await response.json()
    assert.equal(body.success, true)
    assert.equal(body.data.historicalTransactionCount, 5)
    assert.equal(body.data.transactions.length, 5)
    assert.deepEqual(body.data.summary, {
      count: 5,
      income: 520000,
      expense: 328500,
    })
    assert.equal(body.data.monthlyRecap.length, 1)
    const octoberRecap = body.data.monthlyRecap.at(-1)
    assert.equal(octoberRecap.month, '2026-10')
    assert.equal(octoberRecap.totals.closingBalance, 17228200)
  })

  it('GET /api/admin/finance/report mendukung filter periode, jenis, kategori, pencarian, dan pagination', async () => {
    const octResponse = await fetch(
      `${baseUrl}/finance/report?startDate=2026-10-01&endDate=2026-10-20&type=income`
    )
    assert.equal(octResponse.status, 200)
    const octBody = await octResponse.json()
    assert.equal(octBody.data.transactions.length, 2)
    assert.equal(octBody.data.summary.income, 520000)
    assert.equal(octBody.data.summary.expense, 0)

    const pagedResponse = await fetch(
      `${baseUrl}/finance/report?type=income&page=1&pageSize=20`
    )
    assert.equal(pagedResponse.status, 200)
    const pagedBody = await pagedResponse.json()
    assert.equal(pagedBody.data.transactions.length, 2)
    assert.deepEqual(pagedBody.data.pagination, {
      page: 1,
      pageSize: 20,
      totalItems: 2,
      totalPages: 1,
    })

    const badRangeResponse = await fetch(
      `${baseUrl}/finance/report?startDate=2026-10-20&endDate=2026-10-01`
    )
    assert.equal(badRangeResponse.status, 400)
  })

  it('CRUD /api/admin/categories memvalidasi input, duplikasi, warna, dan proteksi hapus kategori', async () => {
    const createRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '  Dana   Sosial  ', color: 'teal' }),
    })
    assert.equal(createRes.status, 201)
    const created = (await createRes.json()).data
    assert.equal(created.label, 'Dana Sosial')
    assert.equal(created.color, 'teal')
    assert.equal(created.closingBalance, 0)

    // Tolak duplikat nama tanpa membedakan huruf besar/kecil
    const dupRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'dana sosial', color: 'purple' }),
    })
    assert.equal(dupRes.status, 400)

    // Tolak warna di luar daftar allowlist
    const badColorRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kategori Warna Salah', color: 'pink' }),
    })
    assert.equal(badColorRes.status, 400)

    // Edit kategori berhasil
    const updateRes = await fetch(`${baseUrl}/categories/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dana Sosial Warga', color: 'purple' }),
    })
    assert.equal(updateRes.status, 200)
    const updated = (await updateRes.json()).data
    assert.equal(updated.label, 'Dana Sosial Warga')
    assert.equal(updated.color, 'purple')

    // Tolak hapus kategori awal yang memiliki saldo dan transaksi
    const protectedDeleteRes = await fetch(`${baseUrl}/categories/mosque`, {
      method: 'DELETE',
    })
    assert.equal(protectedDeleteRes.status, 400)

    // Hapus kategori baru yang belum memiliki transaksi dan bersaldo nol berhasil
    const deleteRes = await fetch(`${baseUrl}/categories/${created.id}`, {
      method: 'DELETE',
    })
    assert.equal(deleteRes.status, 200)
  })

  it('CRUD /api/admin/transactions memvalidasi input, memperbarui laporan, dan melindungi kategori terpakai', async () => {
    // Buat kategori baru untuk diuji relasi transaksinya
    const catRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kotak Ramadhan', color: 'gold' }),
    })
    const newCategory = (await catRes.json()).data

    // Tambah transaksi pemasukan
    const createIncomeRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2026-10-18',
        categoryId: newCategory.id,
        description: 'Infaq Buka Bersama',
        amount: '250000',
        personName: 'Hamba Allah',
        notes: 'Tunai melalui takmir',
        showDonorNamePublic: true,
      }),
    })
    assert.equal(createIncomeRes.status, 201)
    const createdTrx = (await createIncomeRes.json()).data
    assert.equal(createdTrx.amount, 250000)
    assert.equal(createdTrx.notes, 'Tunai melalui takmir')
    assert.equal(createdTrx.showDonorNamePublic, true)

    // Kategori baru kini memiliki transaksi aktif sehingga tidak boleh dihapus
    const blockedCatDelete = await fetch(`${baseUrl}/categories/${newCategory.id}`, {
      method: 'DELETE',
    })
    assert.equal(blockedCatDelete.status, 400)

    // Tolak transaksi dengan tanggal tidak valid atau nominal 13 digit
    const invalidTrxRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'expense',
        date: '2026-02-29',
        categoryId: 'mosque',
        description: 'Tanggal kabisat palsu',
        amount: 100000,
      }),
    })
    assert.equal(invalidTrxRes.status, 400)

    const tooLargeAmountRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'expense',
        date: '2026-10-18',
        categoryId: 'mosque',
        description: 'Nominal 13 digit',
        amount: '1000000000000',
      }),
    })
    assert.equal(tooLargeAmountRes.status, 400)

    // Lihat detail transaksi
    const detailRes = await fetch(`${baseUrl}/transactions/${createdTrx.id}`)
    assert.equal(detailRes.status, 200)
    const detailTrx = (await detailRes.json()).data
    assert.equal(detailTrx.description, 'Infaq Buka Bersama')
    assert.equal(detailTrx.notes, 'Tunai melalui takmir')

    // Pastikan catatan keterangan juga tampil pada laporan versi admin
    const adminReportRes = await fetch(
      `${baseUrl}/finance/report?startDate=2026-10-18&endDate=2026-10-18`
    )
    assert.equal(adminReportRes.status, 200)
    const adminReportTrx = (await adminReportRes.json()).data.transactions.find(
      (item) => item.id === createdTrx.id
    )
    assert.equal(adminReportTrx?.notes, 'Tunai melalui takmir')

    // Edit transaksi
    const editRes = await fetch(`${baseUrl}/transactions/${createdTrx.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: '2026-10-19',
        categoryId: newCategory.id,
        description: 'Infaq Buka Bersama (Koreksi)',
        amount: 300000,
        personName: 'Hamba Allah',
        notes: 'Koreksi nominal',
        showDonorNamePublic: false,
      }),
    })
    assert.equal(editRes.status, 200)
    const editedTrx = (await editRes.json()).data
    assert.equal(editedTrx.amount, 300000)
    assert.equal(editedTrx.description, 'Infaq Buka Bersama (Koreksi)')
    assert.equal(editedTrx.notes, 'Koreksi nominal')

    // Hapus transaksi
    const deleteTrxRes = await fetch(`${baseUrl}/transactions/${createdTrx.id}`, {
      method: 'DELETE',
    })
    assert.equal(deleteTrxRes.status, 200)

    const afterDeleteDetail = await fetch(`${baseUrl}/transactions/${createdTrx.id}`)
    assert.equal(afterDeleteDetail.status, 404)

    // Setelah transaksi dihapus, kategori baru bisa dihapus kembali
    const cleanCatDelete = await fetch(`${baseUrl}/categories/${newCategory.id}`, {
      method: 'DELETE',
    })
    assert.equal(cleanCatDelete.status, 200)
  })

  it('POST /api/admin/transactions dengan createReceipt membuat pemasukan dan kwitansi atomik serta fallback Hamba Allah', async () => {
    const defaultRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2026-10-19',
        categoryId: 'mosque',
        description: 'Infaq tanpa kwitansi',
        amount: 50000,
      }),
    })
    assert.equal(defaultRes.status, 201)
    const plainTrx = (await defaultRes.json()).data
    assert.equal('receipt' in plainTrx, false)

    const badMethodRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2026-10-19',
        categoryId: 'mosque',
        description: 'Infaq metode salah',
        amount: 50000,
        createReceipt: true,
        receiptPaymentMethod: 'Cek',
      }),
    })
    assert.equal(badMethodRes.status, 400)

    const withReceiptRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2026-10-20',
        categoryId: 'mosque',
        description: 'Infaq Jumat Berjamaah',
        amount: 750000,
        personName: '',
        createReceipt: true,
        receiptPaymentMethod: 'Transfer Bank',
      }),
    })
    assert.equal(withReceiptRes.status, 201)
    const createdWithReceipt = (await withReceiptRes.json()).data
    assert.equal(createdWithReceipt.amount, 750000)
    assert.ok(createdWithReceipt.receipt)
    assert.equal(createdWithReceipt.receipt.transactionId, createdWithReceipt.id)
    assert.equal(createdWithReceipt.receipt.type, 'pemasukan')
    assert.equal(createdWithReceipt.receipt.payer, 'Hamba Allah')
    assert.equal(createdWithReceipt.receipt.method, 'Transfer')
    assert.equal(createdWithReceipt.receipt.status, 'Aktif')

    const expenseWithReceiptRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'expense',
        date: '2026-10-20',
        categoryId: 'mosque',
        description: 'Pencairan Dana Kajian',
        amount: 320000,
        personName: '',
        createReceipt: true,
        receiptPaymentMethod: 'QRIS',
      }),
    })
    assert.equal(expenseWithReceiptRes.status, 201)
    const createdExpenseWithReceipt = (await expenseWithReceiptRes.json()).data
    assert.equal(createdExpenseWithReceipt.type, 'expense')
    assert.ok(createdExpenseWithReceipt.receipt)
    assert.equal(createdExpenseWithReceipt.receipt.transactionId, createdExpenseWithReceipt.id)
    assert.equal(createdExpenseWithReceipt.receipt.type, 'pengeluaran')
    assert.equal(createdExpenseWithReceipt.receipt.payer, 'Penerima')
    assert.equal(createdExpenseWithReceipt.receipt.method, 'QRIS')
    assert.equal(createdExpenseWithReceipt.receipt.status, 'Aktif')
  })

  it('adminFinanceRepository menyertakan kolom keterangan (notes) pada query laporan, detail, INSERT, dan UPDATE (MariaDB mysql2)', async () => {
    const queries = []
    let lastInsertedNotes = null
    let lastUpdatedNotes = null

    const mockConn = {
      async beginTransaction() {
        queries.push({ sql: 'BEGIN', params: [] })
      },
      async commit() {
        queries.push({ sql: 'COMMIT', params: [] })
      },
      async rollback() {
        queries.push({ sql: 'ROLLBACK', params: [] })
      },
      async query(sql, params = []) {
        queries.push({ sql, params })
        if (sql.includes('FROM m_pengguna')) {
          return [[{ id: 1, nama: 'Super Admin', email: 'superadmin@masjid.id' }], []]
        }
        if (sql.includes('FROM v_saldo_kategori_dana')) {
          return [[
            {
              kategori_dana_id: 1,
              nama_kategori: 'Kas Masjid',
              aktif: 1,
              saldo_awal: 0,
              total_masuk: 0,
              total_keluar: 0,
              transfer_masuk: 0,
              transfer_keluar: 0,
              saldo_terkini: 0,
            },
          ], []]
        }
        if (sql.includes('MIN(tanggal)')) {
          return [[{ min_date: '2026-10-01', max_date: '2026-10-20', total_count: 1 }], []]
        }
        if (sql.includes('FROM m_kategori_dana')) {
          return [[{ id: 1, nama_kategori: 'Kas Masjid' }], []]
        }
        if (sql.startsWith('INSERT INTO t_transaksi')) {
          lastInsertedNotes = params[6]
          return [{ insertId: 77, affectedRows: 1 }, []]
        }
        if (sql.startsWith('UPDATE t_transaksi')) {
          lastUpdatedNotes = params[4]
          return [{ affectedRows: 1 }, []]
        }
        if (sql.includes('FROM t_transaksi') && sql.includes('WHERE id = ?')) {
          return [[
            {
              id: 77,
              kategori_dana_id: 1,
              jenis: 'MASUK',
              uraian: lastUpdatedNotes !== null ? 'Infaq Jumatan Revisi' : 'Infaq Jumatan',
              nominal: lastUpdatedNotes !== null ? 75000 : 50000,
              keterangan: lastUpdatedNotes !== null ? lastUpdatedNotes : lastInsertedNotes,
              tanggal: lastUpdatedNotes !== null ? '2026-10-19' : '2026-10-18',
            },
          ], []]
        }
        return [[], []]
      },
      release() {},
    }
    const mockDb = {
      async getConnection() {
        return mockConn
      },
      async query(sql, params = []) {
        queries.push({ sql, params })
        if (sql.includes('SUM(CASE WHEN jenis')) {
          return [[{ count: 1, total_income: 50000, total_expense: 0 }], []]
        }
        if (sql.includes('EXISTS (SELECT 1 FROM t_transaksi')) {
          return [[{ is_used: 1 }], []]
        }
        if (sql.includes('WHERE id = ?')) {
          return [[
            {
              id: 77,
              kategori_dana_id: 1,
              pengguna_id: 1,
              jenis: 'MASUK',
              nama_kategori: 'Kas Masjid',
              uraian: 'Infaq Jumatan',
              nominal: 50000,
              keterangan: 'Catatan detail transaksi',
              tanggal: '2026-10-18',
              created_by_nama: 'Super Admin',
            },
          ], []]
        }
        if (sql.includes('FROM t_transaksi') && sql.includes('LIMIT ? OFFSET ?')) {
          return [[
            {
              id: 77,
              tanggal: '2026-10-18',
              kategori_dana_id: 1,
              jenis: 'MASUK',
              uraian: 'Infaq Jumatan',
              nominal: 50000,
              keterangan: 'Catatan laporan admin',
              created_by_nama: 'Super Admin',
            },
          ], []]
        }
        return [[], []]
      },
    }

    const repo = createAdminFinanceRepository(mockDb)
    const inserted = await repo.insertTransaction(
      {
        categoryId: 'mosque',
        type: 'income',
        description: 'Infaq Jumatan',
        amount: 50000,
        notes: 'Catatan awal',
        date: '2026-10-18',
      },
      1
    )
    assert.equal(inserted.notes, 'Catatan awal')

    const updated = await repo.updateTransactionById(
      77,
      {
        categoryId: 'mosque',
        description: 'Infaq Jumatan Revisi',
        amount: 75000,
        notes: 'Catatan edit',
        date: '2026-10-19',
      },
      1
    )
    assert.equal(updated.notes, 'Catatan edit')

    const detail = await repo.findTransactionById(77)
    assert.equal(detail.notes, 'Catatan detail transaksi')

    const report = await repo.queryFinanceReport({
      startDate: '2026-10-01',
      endDate: '2026-10-20',
      query: 'Jumatan',
    })
    assert.equal(report.transactions[0].notes, 'Catatan laporan admin')

    const used = await repo.hasCategoryUsage('mosque')
    assert.equal(used, true)

    const sqlTexts = queries.map((item) => item.sql)
    assert.ok(sqlTexts.some((sql) => sql.includes('INSERT INTO t_transaksi') && sql.includes('keterangan')))
    assert.ok(sqlTexts.some((sql) => sql.includes('UPDATE t_transaksi') && sql.includes('keterangan = ?')))
    assert.ok(sqlTexts.some((sql) => sql.includes('WHERE id = ?') && sql.includes('keterangan')))
    assert.ok(sqlTexts.some((sql) => sql.includes('LIMIT ? OFFSET ?') && sql.includes('keterangan')))
    assert.equal(
      sqlTexts.some((sql) => /keu_masjid\.|RETURNING|ILIKE|to_char|set_config|\$\d|::date|::int/.test(sql)),
      false
    )
  })

  it('adminFinanceRepository.deleteTransactionById melepas transaksi_id pada t_konfirmasi_infaq sebelum menghapus t_transaksi', async () => {
    const executed = []
    const mockConn = {
      async beginTransaction() {
        executed.push({ sql: 'BEGIN', params: [] })
      },
      async commit() {
        executed.push({ sql: 'COMMIT', params: [] })
      },
      async rollback() {
        executed.push({ sql: 'ROLLBACK', params: [] })
      },
      async query(sql, params = []) {
        executed.push({ sql, params })
        if (sql.includes('DELETE FROM t_transaksi')) {
          return [{ affectedRows: 1 }, []]
        }
        return [[], []]
      },
      release() {},
    }
    const repo = createAdminFinanceRepository({
      async getConnection() {
        return mockConn
      },
    })

    const deleted = await repo.deleteTransactionById('389', 1)
    assert.equal(deleted, true)

    const unlinkIdx = executed.findIndex(
      (entry) =>
        entry.sql.includes('UPDATE t_konfirmasi_infaq') &&
        entry.sql.includes('SET transaksi_id = NULL')
    )
    const deleteIdx = executed.findIndex((entry) =>
      entry.sql.includes('DELETE FROM t_transaksi')
    )
    assert.ok(unlinkIdx > 0, 'Harus menjalankan UPDATE unlink t_konfirmasi_infaq')
    assert.ok(deleteIdx > unlinkIdx, 'UPDATE unlink harus dieksekusi sebelum DELETE t_transaksi')
    assert.deepEqual(executed[unlinkIdx].params, [1, 389])
    assert.deepEqual(executed[deleteIdx].params, [389])
  })

  it('createAdminFinanceRepository menyimpan & membaca m_kategori_dana.warna, mempertahankan warna saat PUT tanpa color, dan fallback aman pada skema lama', async () => {
    const queries = []
    let storedColor = null
    let legacySchema = false
    const makeBadWarnaError = () => Object.assign(new Error("Unknown column 'kd.warna' in 'field list'"), {
      errno: 1054,
      code: 'ER_BAD_FIELD_ERROR',
      sqlMessage: "Unknown column 'kd.warna' in 'field list'",
    })

    const runQuery = async (sql, params = []) => {
      queries.push({ sql, params })
      if (legacySchema && sql.includes('warna')) {
        throw makeBadWarnaError()
      }
      if (sql.includes('FROM m_pengguna')) {
        return [[{ id: 1, nama: 'Super Admin', email: 'superadmin@masjid.id' }], []]
      }
      if (sql.startsWith('INSERT INTO m_kategori_dana')) {
        if (sql.includes('warna')) storedColor = params[1]
        return [{ insertId: 9, affectedRows: 1 }, []]
      }
      if (sql.startsWith('UPDATE m_kategori_dana')) {
        if (sql.includes('warna = ?')) storedColor = params[1]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('FROM m_kategori_dana') && sql.includes('WHERE id = ?')) {
        return [[{ id: 9, nama_kategori: 'Dana Wakaf', warna: storedColor, saldo_awal: '0.00', saldo_terkini: '0.00' }], []]
      }
      if (sql.includes('FROM v_saldo_kategori_dana')) {
        return [[
          {
            kategori_dana_id: 1,
            nama_kategori: 'Kas Masjid',
            aktif: 1,
            saldo_awal: '100000.00',
            total_masuk: '0.00',
            total_keluar: '0.00',
            transfer_masuk: '0.00',
            transfer_keluar: '0.00',
            saldo_terkini: '100000.00',
            warna: legacySchema ? undefined : 'purple',
          },
          {
            kategori_dana_id: 9,
            nama_kategori: 'Dana Wakaf',
            aktif: 1,
            saldo_awal: '0.00',
            total_masuk: '0.00',
            total_keluar: '0.00',
            transfer_masuk: '0.00',
            transfer_keluar: '0.00',
            saldo_terkini: '0.00',
            warna: legacySchema ? undefined : storedColor,
          },
        ], []]
      }
      if (sql.includes('FROM v_rekap_bulanan_per_dana')) {
        return [[{
          month_key: '2026-10',
          kategori_dana_id: 1,
          nama_kategori: 'Kas Masjid',
          saldo_awal_bulan: '100000.00',
          total_masuk: '0.00',
          total_keluar: '0.00',
          saldo_akhir_bulan: '100000.00',
          warna: legacySchema ? undefined : 'purple',
        }], []]
      }
      if (sql.includes('MIN(tanggal)')) {
        return [[{ min_date: '2026-10-01', max_date: '2026-10-20', total_count: 0 }], []]
      }
      if (sql.includes('SUM(CASE WHEN jenis')) {
        return [[{ count: 0, total_income: 0, total_expense: 0 }], []]
      }
      return [[], []]
    }

    const mockConn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      query: runQuery,
      release() {},
    }
    const repo = createAdminFinanceRepository({
      async getConnection() { return mockConn },
      query: runQuery,
    })

    // 1. Insert dengan warna menyertakan kolom warna
    const created = await repo.insertCategory({ label: 'Dana Wakaf', color: 'teal' }, 1)
    assert.equal(storedColor, 'teal')
    assert.equal(created.color, 'teal')

    // 2. Dashboard, list kategori, dan report (termasuk monthlyRecap) memakai warna dari DB
    const dashboard = await repo.getDashboardData()
    assert.equal(dashboard.categories[0].color, 'purple')
    const listed = await repo.findCategories()
    assert.equal(listed[0].color, 'purple')
    assert.equal(listed[1].color, 'teal')
    const report = await repo.queryFinanceReport({ startDate: '2026-10-01', endDate: '2026-10-20' })
    assert.equal(report.categories[0].color, 'purple')
    assert.equal(report.monthlyRecap[0].categories[0].color, 'purple')

    // 3. Update tanpa color tidak menimpa warna tersimpan di DB
    await repo.updateCategoryById('9', { label: 'Dana Wakaf Tunai', color: undefined }, 1)
    assert.equal(storedColor, 'teal')
    const lastUpdateNoColor = queries.filter((q) => q.sql.startsWith('UPDATE m_kategori_dana')).at(-1)
    assert.equal(lastUpdateNoColor.sql.includes('warna = ?'), false)

    // 4. Update dengan color memperbarui kolom warna
    await repo.updateCategoryById('9', { label: 'Dana Wakaf Tunai', color: 'gold' }, 1)
    assert.equal(storedColor, 'gold')

    // 5. Fallback aman saat warna NULL
    storedColor = null
    const listedNull = await repo.findCategories()
    assert.ok(repo.getAllowedColors().includes(listedNull[1].color))

    // 6. Fallback aman saat bertemu skema lama tanpa kolom warna (ER_BAD_FIELD_ERROR / 1054)
    legacySchema = true
    const legacyList = await repo.findCategories()
    assert.equal(legacyList[0].color, 'green')
    const legacyCreated = await repo.insertCategory({ label: 'Legacy', color: 'red' }, 1)
    assert.ok(repo.getAllowedColors().includes(legacyCreated.color))
    const legacyReport = await repo.queryFinanceReport({ startDate: '2026-10-01', endDate: '2026-10-20' })
    assert.equal(legacyReport.monthlyRecap[0].categories[0].color, 'green')
  })

  it('POST/PUT /api/admin/categories menormalisasi warna valid dan menolak null/kosong', async () => {
    const nullRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Warna Null', color: null }),
    })
    assert.equal(nullRes.status, 400)

    const emptyRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Warna Kosong', color: '' }),
    })
    assert.equal(emptyRes.status, 400)

    const upperRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Warna Kapital', color: '  GOLD ' }),
    })
    assert.equal(upperRes.status, 201)
    const created = (await upperRes.json()).data
    assert.equal(created.color, 'gold')

    await fetch(`${baseUrl}/categories/${created.id}`, { method: 'DELETE' })
  })
})

