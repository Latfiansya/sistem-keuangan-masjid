import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { buildTransactionSearchIndex, compareTransactionsByDate, filterAndSearchTransactions } from '../src/utils/transactionSearch.js'

const categories = [
  { id: 'mosque', label: 'Kas Masjid' },
  { id: 'friday', label: 'Infaq Jumat' },
  { id: 'maintenance', label: 'Dana Pembangunan' },
]

const sampleTransactions = [
  { id: '101', date: '2026-10-05', categoryId: 'mosque', type: 'income', description: 'Infaq Pengajian Malam Kamis', notes: 'Titipan RT 03', amount: 117000 },
  { id: '102', date: '2026-11-28', categoryId: 'friday', type: 'income', description: 'Kotak Infaq Jumat Pekan 4', notes: 'Disetor bendahara', amount: 850000 },
  { id: '105', date: '2026-11-28', categoryId: 'maintenance', type: 'income', description: 'Infaq Semen Renovasi', notes: 'Nota #INV-2026', amount: 1250000 },
  { id: '103', date: '2026-11-12', categoryId: 'mosque', type: 'expense', description: 'Tagihan Listrik Masjid', notes: 'Meteran utama', amount: 425000 },
]

test('search index mendukung pencarian tanggal (ISO, DD/MM/YYYY, bulan penuh/singkat), uraian, keterangan, dan nominal', () => {
  const indexed = buildTransactionSearchIndex(sampleTransactions, categories)

  // Tanggal DD/MM/YYYY, DD-MM-YYYY, ISO, nama bulan penuh & singkat
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '28/11/2026' }).map((t) => t.id), ['105', '102'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '28-11-2026' }).map((t) => t.id), ['105', '102'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '2026-10-05' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'Oktober' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'nov' }).map((t) => t.id), ['105', '102', '103'])

  // Keterangan (notes) dan uraian
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'Titipan RT 03' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'INV-2026' }).map((t) => t.id), ['105'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'listrik' }).map((t) => t.id), ['103'])

  // Nominal angka polos, bertitik, dan berawalan Rp
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '117000' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '117.000' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: 'Rp 117.000' }).map((t) => t.id), ['101'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { query: '1.250.000' }).map((t) => t.id), ['105'])
})

test('komposisi filter kategori dulu lalu search index, serta sortir desc default & toggle asc dengan tie-breaker id', () => {
  const indexed = buildTransactionSearchIndex(sampleTransactions, categories)

  // Default desc: tanggal terbaru di atas, tie-breaker id DESC (105 di atas 102)
  assert.deepEqual(filterAndSearchTransactions(indexed).map((t) => t.id), ['105', '102', '103', '101'])
  // Toggle asc: tanggal terlama di atas, tie-breaker id ASC (102 di atas 105)
  assert.deepEqual(filterAndSearchTransactions(indexed, { sortOrder: 'asc' }).map((t) => t.id), ['101', '103', '102', '105'])

  // Filter kategori dulu baru search pada subset
  assert.deepEqual(filterAndSearchTransactions(indexed, { categoryId: 'friday', query: 'Nov' }).map((t) => t.id), ['102'])
  assert.deepEqual(filterAndSearchTransactions(indexed, { categoryId: 'mosque', query: '28/11/2026' }), [])

  assert.ok(compareTransactionsByDate(sampleTransactions[2], sampleTransactions[1], 'desc') < 0)
  assert.ok(compareTransactionsByDate(sampleTransactions[1], sampleTransactions[2], 'asc') < 0)
})

test('apiClient menangani respons non-JSON (502/HTML/kosong) dengan pesan status HTTP yang informatif', async () => {
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
    define: { 'import.meta.env.VITE_DATA_SOURCE': '"api"' },
  })
  const originalFetch = globalThis.fetch
  try {
    const { apiRequest } = await server.ssrLoadModule('/src/utils/apiClient.js')
    globalThis.fetch = async () => new Response('<html>502 Bad Gateway</html>', { status: 502 })
    await assert.rejects(apiRequest('/admin/receipts/1/cancel', { method: 'POST', body: {} }), /HTTP 502/)

    globalThis.fetch = async () => new Response('', { status: 200 })
    await assert.rejects(apiRequest('/admin/receipts'), /Respons API bukan JSON yang valid/)
  } finally {
    globalThis.fetch = originalFetch
    await server.close()
  }
})
