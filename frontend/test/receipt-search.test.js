import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildReceiptSearchIndex, filterReceipts } from '../src/utils/receiptSearch.js'

const sampleReceipts = [
  {
    id: '101',
    number: '012',
    type: 'pemasukan',
    payer: 'H. Ahmad Fauzi',
    purpose: 'Infaq pembangunan serambi masjid',
    categoryLabel: 'Kotak Pembangunan & Pemeliharaan',
    method: 'QRIS',
    amount: '250000',
    date: '14/11/2026',
    status: 'Aktif',
  },
  {
    id: '102',
    number: '013',
    type: 'pengeluaran',
    payer: 'Toko Bangunan Makmur',
    purpose: 'Pembelian semen dan cat tembok',
    categoryLabel: 'Kas Masjid',
    method: 'Transfer Bank',
    amount: '1750000',
    date: '05/10/2026',
    status: 'Aktif',
  },
  {
    id: '103',
    number: '014',
    type: 'pemasukan',
    payer: 'Hamba Allah',
    purpose: 'Infaq rutin pekanan',
    categoryLabel: '',
    method: 'Tunai',
    amount: '10000',
    date: '2026-08-21',
    status: 'Dibatalkan',
  },
]

test('pencarian kwitansi mencakup nomor, pemberi/penerima, keperluan, jenis, kategori, metode, tanggal multi-format, dan nominal', () => {
  const indexed = buildReceiptSearchIndex(sampleReceipts)
  const search = (query) => filterReceipts(indexed, query).map((item) => item.id)

  assert.deepEqual(search(''), ['101', '102', '103'])
  assert.deepEqual(search('   '), ['101', '102', '103'])

  // Nomor kwitansi (angka saja maupun prefix No.)
  assert.deepEqual(search('012'), ['101'])
  assert.deepEqual(search('No. 013'), ['102'])

  // Nama pemberi / penerima & keperluan
  assert.deepEqual(search('ahmad'), ['101'])
  assert.deepEqual(search('semen'), ['102'])
  assert.deepEqual(search('hamba allah'), ['103'])

  // Jenis, kategori, metode, dan status
  assert.deepEqual(search('pengeluaran'), ['102'])
  assert.deepEqual(search('pemasukan'), ['101', '103'])
  assert.deepEqual(search('pemeliharaan'), ['101'])
  assert.deepEqual(search('qris'), ['101'])
  assert.deepEqual(search('transfer bank'), ['102'])
  assert.deepEqual(search('dibatalkan'), ['103'])

  // Tanggal multi-format (DD/MM/YYYY, YYYY-MM-DD, nama bulan panjang & singkat)
  assert.deepEqual(search('14/11/2026'), ['101'])
  assert.deepEqual(search('2026-11-14'), ['101'])
  assert.deepEqual(search('nov'), ['101'])
  assert.deepEqual(search('oktober'), ['102'])
  assert.deepEqual(search('21/08/2026'), ['103'])
  assert.deepEqual(search('agustus'), ['103'])

  // Nominal angka polos, bertitik, dan dengan prefix Rp
  assert.deepEqual(search('10000'), ['103'])
  assert.deepEqual(search('10.000'), ['103'])
  assert.deepEqual(search('Rp 1.750.000'), ['102'])
  assert.deepEqual(search('250000'), ['101'])

  // Multi-kata (AND) dan hasil kosong
  assert.deepEqual(search('ahmad nov 250.000'), ['101'])
  assert.deepEqual(search('ahmad tunai'), [])
  assert.deepEqual(search('tidak-ditemukan-sama-sekali'), [])
})
