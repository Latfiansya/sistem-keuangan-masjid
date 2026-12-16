import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminCategoryColors, adminCategoryColorStyle } from '../src/utils/adminCategoryColors.js'
import { getVisibleAdminNavigation } from '../src/utils/adminNavigation.js'
import { apiRequest, apiUpload } from '../src/utils/apiClient.js'
import {
  CALENDAR_MONTH_NAMES,
  CALENDAR_WEEKDAYS,
  formatIsoToDisplayDate,
  getTodayIso,
  parseIsoDate,
  toIsoDate,
} from '../src/utils/customDate.js'
import {
  formatReportCompactDate,
  formatReportDayMonth,
  formatReportPeriod,
  formatReportRange,
  formatReportYear,
  formatRupiah,
  formatTransferNote,
} from '../src/utils/reportFormatters.js'
import { describeSheet, getSheetCapacity, getTransferNoteHeight } from '../src/utils/reportPagination.js'
import {
  DEFAULT_MASJID_PHOTO_SHA256S,
  isDefaultMasjidPhoto,
  resolveUploadedImage,
} from '../src/utils/uploadedImage.js'

test('adminCategoryColorStyle mengembalikan variabel CSS swatch untuk warna khusus, warna standar, dan fallback green', () => {
  assert.equal(adminCategoryColors.length, 9)

  const orangeStyle = adminCategoryColorStyle('orange')
  assert.equal(orangeStyle['--category-dot'], '#e78200')
  assert.equal(orangeStyle['--category-badge-color'], '#f16b00')

  const purpleStyle = adminCategoryColorStyle('purple')
  assert.equal(purpleStyle['--category-dot'], '#c771a1')
  assert.equal(purpleStyle['--category-badge-color'], '#974b7b')

  const fallbackStyle = adminCategoryColorStyle('warna-tidak-dikenal')
  assert.deepEqual(fallbackStyle, adminCategoryColorStyle('green'))
})

test('customDate memparsing tanggal ISO valid, menolak tanggal tidak valid/kabisat palsu, dan memformat DD/MM/YYYY', () => {
  assert.equal(CALENDAR_MONTH_NAMES.length, 12)
  assert.equal(CALENDAR_WEEKDAYS.length, 7)

  assert.deepEqual(parseIsoDate('2024-02-29'), { year: 2024, month: 2, day: 29 })
  assert.equal(parseIsoDate('2026-02-29'), null)
  assert.equal(parseIsoDate('2026-04-31'), null)
  assert.equal(parseIsoDate('05/04/2026'), null)
  assert.equal(parseIsoDate(''), null)

  assert.equal(toIsoDate(2026, 4, 5), '2026-04-05')
  assert.equal(formatIsoToDisplayDate('2026-04-05'), '05/04/2026')
  assert.equal(formatIsoToDisplayDate('invalid'), '')
  assert.match(getTodayIso(), /^\d{4}-\d{2}-\d{2}$/)
})

test('uploadedImage memvalidasi path /api/public/files dan mendeteksi foto masjid bawaan via SHA-256', () => {
  const validHash = 'f'.repeat(64)
  assert.equal(
    resolveUploadedImage(`/api/public/files/masjid-photo/${validHash}`),
    `/api/public/files/masjid-photo/${validHash}`
  )
  assert.equal(resolveUploadedImage('/images/masjid.jpg'), null)
  assert.equal(resolveUploadedImage('/api/public/files/masjid-photo/pendek'), null)

  assert.equal(isDefaultMasjidPhoto(null), true)
  assert.equal(isDefaultMasjidPhoto({ photoPath: '/images/lama.jpg', photoSha256: validHash }), true)
  assert.equal(
    isDefaultMasjidPhoto({
      photoPath: `/api/public/files/masjid-photo/${validHash}`,
      photoSha256: DEFAULT_MASJID_PHOTO_SHA256S[0],
    }),
    true
  )
  assert.equal(
    isDefaultMasjidPhoto({
      photoPath: `/api/public/files/masjid-photo/${validHash}`,
      photoSha256: validHash,
    }),
    false
  )
})

test('getVisibleAdminNavigation menyembunyikan Kelola Akun untuk Admin biasa dan menampilkannya untuk Super Admin', () => {
  const flattenTos = (groups) => groups.flatMap((g) => g.items.map((item) => item.to))

  assert.equal(flattenTos(getVisibleAdminNavigation('Super Admin', 'api')).includes('/admin/kelola-akun'), true)
  assert.equal(flattenTos(getVisibleAdminNavigation('Admin', 'api')).includes('/admin/kelola-akun'), false)
  assert.equal(flattenTos(getVisibleAdminNavigation('', 'api')).includes('/admin/kelola-akun'), false)

  // Pada mode mock, role kosong (default demo) tetap menampilkan menu Super Admin
  assert.equal(flattenTos(getVisibleAdminNavigation('', 'mock')).includes('/admin/kelola-akun'), true)
  assert.equal(flattenTos(getVisibleAdminNavigation('Admin', 'mock')).includes('/admin/kelola-akun'), false)
})

test('apiRequest menangani GET/POST sukses, error envelope JSON, non-JSON/502, galat jaringan, dan AbortSignal', async () => {
  const originalFetch = globalThis.fetch
  const calls = []

  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init })
      if (url.endsWith('/ok')) {
        return new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200 })
      }
      if (url.endsWith('/fail-json')) {
        return new Response(
          JSON.stringify({ success: false, error: { code: 'FORBIDDEN', message: 'Akses ditolak.' } }),
          { status: 403 }
        )
      }
      if (url.endsWith('/bad-gateway')) {
        return new Response('<html>502 Bad Gateway</html>', { status: 502 })
      }
      if (url.endsWith('/empty-ok')) {
        return new Response('', { status: 200 })
      }
      throw new TypeError('fetch failed')
    }

    const okData = await apiRequest('/ok', { method: 'POST', body: { nama: 'Infaq' } })
    assert.deepEqual(okData, { ok: 1 })
    assert.equal(calls[0].init.credentials, 'include')
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json')

    await assert.rejects(
      apiRequest('/fail-json'),
      (err) => err.status === 403 && err.code === 'FORBIDDEN' && err.message === 'Akses ditolak.'
    )
    await assert.rejects(apiRequest('/bad-gateway'), /HTTP 502/)
    await assert.rejects(apiRequest('/empty-ok'), /bukan JSON/)
    await assert.rejects(apiRequest('/network-error'), /Tidak dapat terhubung ke API/)

    const controller = new AbortController()
    controller.abort()
    await assert.rejects(apiRequest('/ok', { signal: controller.signal }), { name: 'AbortError' })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('apiUpload mengirim berkas biner via PUT serta memetakan HTTP 413, error JSON, dan AbortSignal', async () => {
  const originalFetch = globalThis.fetch
  const sampleFile = new File([new Uint8Array([1, 2, 3])], 'qris.png', { type: 'image/png' })

  try {
    globalThis.fetch = async (url, init) => {
      if (url.endsWith('/upload-ok')) {
        assert.equal(init.method, 'PUT')
        assert.equal(init.credentials, 'include')
        assert.equal(init.headers['Content-Type'], 'image/png')
        return new Response(JSON.stringify({ success: true, data: { path: '/api/public/files/qris/abc' } }), { status: 201 })
      }
      if (url.endsWith('/upload-413')) {
        return new Response('Payload Too Large', { status: 413 })
      }
      if (url.endsWith('/upload-415')) {
        return new Response(
          JSON.stringify({ success: false, error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Format ditolak.' } }),
          { status: 415 }
        )
      }
      throw new TypeError('network down')
    }

    const uploaded = await apiUpload('/upload-ok', sampleFile)
    assert.equal(uploaded.path, '/api/public/files/qris/abc')
    await assert.rejects(apiUpload('/upload-413', sampleFile), /melebihi batas maksimum/)
    await assert.rejects(
      apiUpload('/upload-415', sampleFile),
      (err) => err.status === 415 && err.code === 'UNSUPPORTED_MEDIA_TYPE'
    )
    await assert.rejects(apiUpload('/upload-net', sampleFile), /Tidak dapat terhubung ke API/)

    const controller = new AbortController()
    controller.abort()
    await assert.rejects(apiUpload('/upload-ok', sampleFile, { signal: controller.signal }), { name: 'AbortError' })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('reportFormatters dan reportPagination memformat rentang, catatan transfer, deskripsi lembar, dan batas kapasitas', () => {
  assert.equal(formatRupiah(150000), 'Rp 150.000')
  assert.equal(formatTransferNote([]), '')
  assert.match(
    formatTransferNote([
      { fromCategoryLabel: 'Kas Masjid', toCategoryLabel: 'Pembangunan', amount: 250000, date: '2026-04-12' },
    ]),
    /Kas Masjid → Pembangunan Rp 250\.000/
  )

  assert.equal(formatReportYear({ startDate: '2026-01-01', endDate: '2026-12-31' }), '2026')
  assert.equal(formatReportYear({ startDate: '2025-12-01', endDate: '2026-01-31' }), '2025–2026')
  assert.equal(formatReportRange({ startDate: '2026-04-10', endDate: '2026-04-10' }), '10 April 2026')
  assert.equal(formatReportRange({ startDate: '2026-04-01', endDate: '2026-04-15' }), '1–15 April 2026')
  assert.equal(formatReportRange({ startDate: '2026-03-28', endDate: '2026-04-05' }), '28 Maret 2026 – 5 April 2026')
  assert.equal(formatReportPeriod({ startDate: '2026-04-01', endDate: '2026-04-30' }), 'April 2026')
  assert.equal(formatReportPeriod({ startDate: '2026-04-02', endDate: '2026-04-30' }), '2 April 2026 – 30 April 2026')
  assert.equal(formatReportDayMonth('2026-09-05'), '05/09')
  assert.equal(formatReportCompactDate('2026-09-05'), '05/09/2026')
  assert.equal(formatReportCompactDate('invalid'), 'invalid')

  assert.equal(getTransferNoteHeight([]), 0)
  assert.ok(
    getTransferNoteHeight([
      { fromCategoryLabel: 'Kas', toCategoryLabel: 'Pembangunan', amount: 50000, date: '2026-04-10' },
    ]) > 0
  )
  assert.throws(() => getSheetCapacity(45), /terlalu panjang/)

  assert.equal(
    describeSheet({ income: [{ id: 1 }, { id: 2 }], incomeStart: 1, expense: [{ id: 3 }], expenseStart: 1, showSummary: true }),
    'Pemasukan 1–2 · Pengeluaran 1–1 · Resume saldo periode'
  )
  assert.equal(
    describeSheet({ income: [], incomeStart: 1, expense: [], expenseStart: 1, showSummary: false }),
    ''
  )
})
