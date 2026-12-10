import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import {
  buildDuplicateTransactionValues,
  getQuickDescriptionPresets,
  getTodayWibIsoDate,
} from '../src/utils/quickTransactionPresets.js'

test('getQuickDescriptionPresets menyaring type & categoryId, normalisasi case/spasi, simpan ejaan terbaru, urut frekuensi DESC lalu tanggal DESC', () => {
  const transactions = [
    { id: '1', type: 'income', categoryId: 'mosque', date: '2026-10-01', description: 'infaq jumat' },
    { id: '2', type: 'income', categoryId: 'mosque', date: '2026-10-08', description: 'Infaq  Jumat' },
    { id: '3', type: 'income', categoryId: 'mosque', date: '2026-10-15', description: 'Infaq Jumat' },
    { id: '4', type: 'income', categoryId: 'mosque', date: '2026-10-12', description: 'Infaq Pengajian Malam Kamis' },
    { id: '5', type: 'income', categoryId: 'mosque', date: '2026-10-19', description: 'Infaq Pengajian Malam Kamis' },
    { id: '6', type: 'income', categoryId: 'mosque', date: '2026-10-18', description: 'Kotak Harian' },
    { id: '7', type: 'income', categoryId: 'mosque', date: '2026-10-14', description: 'Donasi Operasional' },
    { id: '8', type: 'income', categoryId: 'mosque', date: '2026-10-16', description: 'Infaq TPA' },
    { id: '9', type: 'income', categoryId: 'mosque', date: '2026-10-10', description: 'Infaq Subuh' },
    { id: '10', type: 'income', categoryId: 'mosque', date: '2026-10-02', description: 'Infaq Lama Terkalahkan' },
    // Tidak boleh ikut: jenis & kategori berbeda
    { id: '11', type: 'expense', categoryId: 'mosque', date: '2026-10-19', description: 'Tagihan Listrik' },
    { id: '12', type: 'income', categoryId: 'friday', date: '2026-10-19', description: 'Kotak Jumat Berkah' },
  ]

  const presets = getQuickDescriptionPresets(transactions, {
    type: 'income',
    categoryId: 'mosque',
    referenceDate: '2026-10-20',
  })

  assert.equal(presets.length, 6)
  assert.deepEqual(
    presets.map((item) => [item.label, item.count, item.latestDate]),
    [
      ['Infaq Jumat', 3, '2026-10-15'],
      ['Infaq Pengajian Malam Kamis', 2, '2026-10-19'],
      ['Kotak Harian', 1, '2026-10-18'],
      ['Infaq TPA', 1, '2026-10-16'],
      ['Donasi Operasional', 1, '2026-10-14'],
      ['Infaq Subuh', 1, '2026-10-10'],
    ]
  )
})

test('getQuickDescriptionPresets memprioritaskan jendela 90 hari jika unik >= 5 dan fallback seluruh riwayat jika < 5', () => {
  const recentFive = [
    { id: 'old-1', type: 'expense', categoryId: 'mosque', date: '2025-01-01', description: 'Belanja Lama Sangat Sering' },
    { id: 'old-2', type: 'expense', categoryId: 'mosque', date: '2025-01-02', description: 'Belanja Lama Sangat Sering' },
    { id: 'old-3', type: 'expense', categoryId: 'mosque', date: '2025-01-03', description: 'Belanja Lama Sangat Sering' },
    { id: 'old-4', type: 'expense', categoryId: 'mosque', date: '2025-01-04', description: 'Belanja Lama Sangat Sering' },
    { id: 'r1', type: 'expense', categoryId: 'mosque', date: '2026-10-18', description: 'Tagihan Listrik' },
    { id: 'r2', type: 'expense', categoryId: 'mosque', date: '2026-10-17', description: 'Tagihan Air PDAM' },
    { id: 'r3', type: 'expense', categoryId: 'mosque', date: '2026-10-16', description: 'Snack Pengajian' },
    { id: 'r4', type: 'expense', categoryId: 'mosque', date: '2026-10-15', description: 'Kebersihan Masjid' },
    { id: 'r5', type: 'expense', categoryId: 'mosque', date: '2026-10-14', description: 'Bisaroh Khotib' },
  ]

  // Karena ada 5 uraian unik dalam 90 hari terakhir, transaksi tahun 2025 tidak ikut.
  const windowed = getQuickDescriptionPresets(recentFive, {
    type: 'expense',
    categoryId: 'mosque',
    referenceDate: '2026-10-20',
  })
  assert.equal(windowed.length, 5)
  assert.ok(!windowed.some((item) => item.label === 'Belanja Lama Sangat Sering'))

  // Jika dalam 90 hari hanya ada 2 uraian unik (< 5), fallback ke seluruh riwayat.
  const sparseRecent = recentFive.filter((item) => ['old-1', 'old-2', 'old-3', 'old-4', 'r1', 'r2'].includes(item.id))
  const fallback = getQuickDescriptionPresets(sparseRecent, {
    type: 'expense',
    categoryId: 'mosque',
    referenceDate: '2026-10-20',
  })
  assert.deepEqual(
    fallback.map((item) => item.label),
    ['Belanja Lama Sangat Sering', 'Tagihan Listrik', 'Tagihan Air PDAM']
  )
})

test('getQuickDescriptionPresets mengembalikan array kosong bila parameter belum lengkap atau belum ada riwayat', () => {
  assert.deepEqual(getQuickDescriptionPresets([], { type: 'income', categoryId: 'mosque' }), [])
  assert.deepEqual(getQuickDescriptionPresets(null, { type: 'income', categoryId: 'mosque' }), [])
  assert.deepEqual(
    getQuickDescriptionPresets([{ type: 'income', categoryId: 'mosque', date: '2026-10-10', description: 'A' }], {
      type: 'income',
      categoryId: '',
    }),
    []
  )
})

test('getTodayWibIsoDate konsisten mengikuti zona WIB (Asia/Jakarta) di berbagai timezone host', () => {
  const moduleUrl = new URL('../src/utils/quickTransactionPresets.js', import.meta.url).href
  // 2026-11-10T18:30:00Z = 2026-11-11 01:30 WIB, tetapi masih 2026-11-10 10:30 di America/Los_Angeles.
  const instant = '2026-11-10T18:30:00Z'
  for (const timezone of ['America/Los_Angeles', 'UTC', 'Asia/Jakarta']) {
    const script = `import { getTodayWibIsoDate } from ${JSON.stringify(moduleUrl)}; process.stdout.write(getTodayWibIsoDate(new Date(${JSON.stringify(instant)})))`
    assert.equal(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, TZ: timezone },
        encoding: 'utf8',
      }),
      '2026-11-11'
    )
  }
  assert.equal(getTodayWibIsoDate(new Date('2026-11-10T16:59:59Z')), '2026-11-10')
})

test('buildDuplicateTransactionValues mengisi kategori/uraian/nominal/keterangan otomatis dan tanggal hari ini WIB', () => {
  const now = new Date('2026-11-10T18:30:00Z') // 2026-11-11 WIB
  const result = buildDuplicateTransactionValues(
    {
      id: 'trx-99',
      date: '2026-09-05',
      type: 'expense',
      categoryId: 'maintenance',
      description: 'Perawatan AC Masjid',
      amount: 350000,
      notes: 'Teknisi langganan',
    },
    now
  )
  assert.deepEqual(result, {
    date: '2026-11-11',
    categoryId: 'maintenance',
    description: 'Perawatan AC Masjid',
    amount: '350000',
    personName: '',
    showDonorNamePublic: false,
    notes: 'Teknisi langganan',
    createReceipt: false,
    receiptPaymentMethod: 'Tunai',
  })
  assert.equal(buildDuplicateTransactionValues(null), null)
})
