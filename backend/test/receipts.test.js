import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../src/app.js'
import { buildReceiptNumber, getReceiptNumberPrefix, nextReceiptSequence } from '../src/utils/receiptNumber.js'
import { createTestRepositories } from './helpers/testRepositories.js'

describe('Kwitansi mandiri (/api/admin/receipts)', () => {
  let server
  let baseUrl
  let rootUrl
  const valid = { type: 'pemasukan', payer: '  Bapak Ahmad  ', purpose: ' Infaq pembangunan ', method: 'Tunai', amount: 250000, date: '2026-11-23' }
  const post = (body) => fetch(baseUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  before(async () => {
    const app = createApp({ repositories: createTestRepositories() })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    rootUrl = `http://127.0.0.1:${server.address().port}/api/admin`
    baseUrl = `${rootUrl}/receipts`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('format nomor resmi angka urut mulai 1 berlanjut lintas bulan', () => {
    assert.equal(getReceiptNumberPrefix('2026-11-23'), '')
    assert.equal(buildReceiptNumber('2026-11-23', 7), '7')
    assert.equal(nextReceiptSequence([], ''), 1)
    assert.equal(nextReceiptSequence(['1', '3', 'KW/2026/10/0009', 'lain'], ''), 4)
    assert.ok(buildReceiptNumber('2026-11-23', 9999).length <= 50)
  })

  it('POST menerbitkan kwitansi pemasukan & pengeluaran mandiri tanpa menambah transaksi, dan tetap berstatus Aktif meski transactionId null', async () => {
    const beforeReport = (await (await fetch(`${rootUrl}/finance/report`)).json()).data
    const beforeCount = beforeReport.transactions.length

    const first = await post(valid)
    assert.equal(first.status, 201)
    const receipt = (await first.json()).data
    assert.equal(receipt.number, '1')
    assert.equal(receipt.type, 'pemasukan')
    assert.equal(receipt.payer, 'Bapak Ahmad')
    assert.equal(receipt.purpose, 'Infaq pembangunan')
    assert.equal(receipt.amount, 250000)
    assert.equal(receipt.transactionId, null)
    assert.equal(receipt.status, 'Aktif')

    const expenseRes = await post({
      type: 'pengeluaran',
      payer: 'Panitia Santunan Yatim',
      purpose: 'Pencairan dana santunan yatim',
      method: 'Transfer',
      amount: 500000,
      date: '2026-11-24',
    })
    assert.equal(expenseRes.status, 201)
    const second = (await expenseRes.json()).data
    assert.equal(second.number, '2')
    assert.equal(second.type, 'pengeluaran')
    assert.equal(second.transactionId, null)
    assert.equal(second.status, 'Aktif')

    const nextMonth = (await (await post({ ...valid, method: 'QRIS', date: '2026-12-01' })).json()).data
    assert.equal(nextMonth.number, '3')

    const afterReport = (await (await fetch(`${rootUrl}/finance/report`)).json()).data
    assert.equal(afterReport.transactions.length, beforeCount)

    const list = (await (await fetch(baseUrl)).json()).data
    assert.equal(list.totalCount, 3)
    assert.deepEqual(list.receipts.map((item) => item.number), ['3', '2', '1'])
    assert.deepEqual(list.receipts.map((item) => item.status), ['Aktif', 'Aktif', 'Aktif'])
  })

  it('memvalidasi jenis, metode, tanggal, nominal, dan panjang teks tanpa mewajibkan categoryId', async () => {
    assert.equal((await post({ ...valid, type: 'lainnya' })).status, 400)
    assert.equal((await post({ ...valid, method: 'Transfer Bank' })).status, 400)
    assert.equal((await post({ ...valid, date: '2026-02-30' })).status, 400)
    assert.equal((await post({ ...valid, amount: 0 })).status, 400)
    assert.equal((await post({ ...valid, amount: 10.5 })).status, 400)
    assert.equal((await post({ ...valid, payer: '   ' })).status, 400)
    assert.equal((await post({ ...valid, payer: 'a'.repeat(151) })).status, 400)
    assert.equal((await post({ ...valid, purpose: 'a'.repeat(256) })).status, 400)
    assert.equal((await post({ ...valid, purpose: 'Infaq\u0000' })).status, 400)
  })
})

describe('Edit dan batalkan kwitansi (/api/admin/receipts/:id)', () => {
  let server
  let rootUrl
  let baseUrl
  const valid = { type: 'pemasukan', payer: 'Bapak Ahmad', purpose: 'Infaq pembangunan', method: 'Tunai', amount: 250000, date: '2026-11-23' }
  const send = (path, method, body) => fetch(`${baseUrl}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

  before(async () => {
    const app = createApp({ repositories: createTestRepositories() })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    rootUrl = `http://127.0.0.1:${server.address().port}/api/admin`
    baseUrl = `${rootUrl}/receipts`
  })

  after(async () => {
    if (!server) return
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('PUT mengubah isi & jenis kwitansi mandiri tanpa mengubah nomor kwitansi', async () => {
    const created = (await (await send('', 'POST', valid)).json()).data
    assert.equal(created.status, 'Aktif')
    const res = await send(`/${created.id}`, 'PUT', {
      type: 'pengeluaran',
      payer: 'Toko Material Sejahtera',
      purpose: 'Pembelian semen renovasi',
      method: 'QRIS',
      amount: 300000,
      date: '2026-12-02',
    })
    assert.equal(res.status, 200)
    const updated = (await res.json()).data
    assert.equal(updated.number, created.number)
    assert.equal(updated.type, 'pengeluaran')
    assert.equal(updated.payer, 'Toko Material Sejahtera')
    assert.equal(updated.amount, 300000)
    assert.equal((await send(`/${created.id}`, 'PUT', { ...valid, method: 'Cek' })).status, 400)
    assert.equal((await send('/9999', 'PUT', valid)).status, 404)
    assert.equal((await send('/abc', 'PUT', valid)).status, 404)
  })

  it('membatalkan kwitansi mandiri dan kwitansi terhubung transaksi (termasuk opsi hapus transaksi)', async () => {
    const standalone = (await (await send('', 'POST', valid)).json()).data
    const cancelled = await send(`/${standalone.id}/cancel`, 'POST', {})
    assert.equal(cancelled.status, 200)
    const cancelledData = (await cancelled.json()).data
    assert.equal(cancelledData.receipt.status, 'Dibatalkan')
    assert.equal(cancelledData.receipt.transactionId, null)
    assert.equal(cancelledData.deletedTransactionId, null)
    assert.equal((await send(`/${standalone.id}/cancel`, 'POST', {})).status, 409)
    assert.equal((await send(`/${standalone.id}`, 'PUT', valid)).status, 409)

    const linkedRes = await fetch(`${rootUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2026-11-24',
        categoryId: 'mosque',
        description: 'Infaq terhubung kwitansi',
        amount: 450000,
        personName: 'Hamba Allah',
        createReceipt: true,
        receiptPaymentMethod: 'Tunai',
      }),
    })
    const linked = (await linkedRes.json()).data.receipt
    assert.ok(linked.transactionId)

    const both = (await (await send(`/${linked.id}/cancel`, 'POST', { withTransaction: true })).json()).data
    assert.equal(both.deletedTransactionId, linked.transactionId)
    assert.equal(both.receipt.transactionId, null)
    assert.equal(both.receipt.amount, linked.amount)

    const list = (await (await fetch(baseUrl)).json()).data.receipts
    assert.equal(list.find((item) => item.id === standalone.id).status, 'Dibatalkan')
    assert.equal((await send(`/${linked.id}/cancel`, 'POST', { withTransaction: 'ya' })).status, 400)
    assert.equal((await send('/9999/cancel', 'POST', {})).status, 404)
  })

  it('nomor kwitansi yang dibatalkan tidak dipakai ulang dan penolakan saldo diteruskan', async () => {
    const last = (await (await send('', 'POST', { ...valid, date: '2027-01-10' })).json()).data
    assert.equal(last.number, '4')
    await send(`/${last.id}/cancel`, 'POST', {})
    const next = (await (await send('', 'POST', { ...valid, date: '2027-01-11' })).json()).data
    assert.equal(next.number, '5')

    const blockedTrx = await fetch(`${rootUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'income',
        date: '2027-01-12',
        categoryId: 'mosque',
        description: 'saldo-terpakai',
        amount: 100000,
        createReceipt: true,
        receiptPaymentMethod: 'Tunai',
      }),
    })
    const blocked = (await blockedTrx.json()).data.receipt
    const rejected = await send(`/${blocked.id}/cancel`, 'POST', { withTransaction: true })
    assert.equal(rejected.status, 400)
    assert.match((await rejected.json()).error.message, /tidak mencukupi/)
  })
})
