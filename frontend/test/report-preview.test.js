import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mockReport } from '../src/mocks/report.js'
import { calculateReport } from '../src/utils/reportCalculations.js'
import { describeSheet, estimateCategoryLines, estimateReportRowHeight, getSheetCapacity, paginateReport, REPORT_SHEET_LAYOUT } from '../src/utils/reportPagination.js'
import { formatReportRange, formatReportYear } from '../src/utils/reportFormatters.js'

let server
let getReport
let checkReportPassword
let resetMockReportAccess
let ReportPreview
let ReportFormatPicker
before(async () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  server = await createServer({ root, server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify('mock') } })
  ;({ getReport, checkReportPassword, resetMockReportAccess } = await server.ssrLoadModule('/src/services/reportService.js'))
  await checkReportPassword('demo123')
  ;({ default: ReportPreview } = await server.ssrLoadModule('/src/components/ReportPreview.jsx'))
  ;({ default: ReportFormatPicker } = await server.ssrLoadModule('/src/components/ReportFormatPicker.jsx'))
})
after(async () => {
  resetMockReportAccess?.()
  await server?.close()
})

test('laporan April dibagi berdasarkan geometri A4 dengan ringkasan hanya pada lembar terakhir', async () => {
  const report = await getReport()
  const pages = paginateReport(report)
  assert.ok(Math.abs(REPORT_SHEET_LAYOUT.width / REPORT_SHEET_LAYOUT.height - 297 / 210) < .001)
  assert.ok(REPORT_SHEET_LAYOUT.row >= 17 && REPORT_SHEET_LAYOUT.row <= 19)
  assert.equal(REPORT_SHEET_LAYOUT.summaryHeading, 0)
  const cap = getSheetCapacity(3)
  assert.equal(cap.singleFinal, 35)
  assert.equal(cap.regular, 39)
  assert.equal(cap.final, 34)
  // April 2026 (17 pemasukan, 33 pengeluaran) muat dalam 1 halaman penuh dengan 4 kolom tipis.
  assert.deepEqual(pages.map((page) => [page.income.length, page.expense.length, page.showSummary]), [[17, 33, true]])
  assert.ok(getSheetCapacity(1).final > getSheetCapacity(3).final)
  assert.deepEqual(pages.flatMap((page) => page.income).map((item) => item.id), report.transactions.filter((item) => item.type === 'income').map((item) => item.id))
  assert.deepEqual(pages.flatMap((page) => page.expense).map((item) => item.id), report.transactions.filter((item) => item.type === 'expense').map((item) => item.id))
})

test('paginasi greedy mengisi halaman 1 penuh sebelum meluber dan 1 bulan normal (15–30 baris) muat 1 halaman', () => {
  const buildFixture = (incoming, outgoing, categoryCount = 3) => ({
    status: 'ready',
    transactions: [
      ...Array.from({ length: incoming }, (_, i) => ({ id: `in-${i}`, type: 'income', date: '2026-09-05', description: `In ${i}`, categoryId: 'c0', amount: 1000 })),
      ...Array.from({ length: outgoing }, (_, i) => ({ id: `out-${i}`, type: 'expense', date: '2026-09-06', description: `Out ${i}`, categoryId: 'c0', amount: 1000 })),
    ],
    summary: {
      rows: Array.from({ length: categoryCount }, (_, i) => ({ id: `c${i}`, label: `Kat ${i}`, color: 'green', openingBalance: 0, income: 0, expense: 0, closingBalance: 0 })),
      totals: { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 },
      transfers: [],
    },
  })
  for (const count of [15, 22, 27, 30, 35]) {
    const pages = paginateReport(buildFixture(count, Math.min(count, 12)))
    assert.equal(pages.length, 1, `count=${count} harus muat 1 halaman`)
    assert.equal(pages[0].income.length, count)
    assert.equal(pages[0].showSummary, true)
  }
  // Saat singleFinal (35) < longest <= regular (39), halaman 1 diisi penuh (bukan sisa 1–6 baris).
  assert.deepEqual(paginateReport(buildFixture(36, 10)).map((p) => [p.income.length, p.expense.length, p.showSummary]), [[36, 10, false], [0, 0, true]])
  assert.deepEqual(paginateReport(buildFixture(39, 5)).map((p) => [p.income.length, p.expense.length, p.showSummary]), [[39, 5, false], [0, 0, true]])
  assert.deepEqual(paginateReport(buildFixture(40, 2)).map((p) => [p.income.length, p.expense.length, p.showSummary]), [[39, 2, false], [1, 0, true]])
  assert.deepEqual(paginateReport(buildFixture(73, 0)).map((p) => [p.income.length, p.showSummary]), [[39, false], [34, true]])
  assert.deepEqual(paginateReport(buildFixture(74, 0)).map((p) => [p.income.length, p.showSummary]), [[39, false], [35, false], [0, true]])
})

test('jumlah halaman berubah untuk data kosong, batas kapasitas dan transaksi panjang tanpa kehilangan baris', () => {
  const capacity = getSheetCapacity(3)
  const results = new Set()
  for (const [incoming, outgoing] of [[0, 0], [1, 0], [capacity.final, 2], [capacity.final + 1, 0], [3, capacity.regular], [capacity.regular + 1, 1], [60, 100], [120, 4]]) {
    const data = structuredClone(mockReport)
    data.transactions = [['income', incoming], ['expense', outgoing]].flatMap(([type, count]) => Array.from({ length: count }, (_, index) => ({ id: `${type}-${index}`, date: '2026-04-03', type, description: `Uraian fixture panjang ${'uji '.repeat(100)}`, categoryId: 'mosque', amount: 1000 })))
    const report = calculateReport(data)
    const original = structuredClone(report)
    const pages = paginateReport(report)
    results.add(pages.length)
    assert.equal(pages.filter((page) => page.showSummary).length, 1)
    assert.ok(pages.at(-1).showSummary)
    for (const page of pages) {
      const limit = pages.length === 1 ? capacity.singleFinal : (page.showSummary ? capacity.final : capacity.regular)
      assert.ok(page.income.length <= limit && page.expense.length <= limit)
    }
    for (const type of ['income', 'expense']) {
      const ids = pages.flatMap((page) => page[type]).map((item) => item.id)
      assert.deepEqual(ids, report.transactions.filter((item) => item.type === type).map((item) => item.id))
      assert.equal(new Set(ids).size, ids.length)
    }
    if (pages[0].income.length) pages[0].income[0].amount = 0
    assert.deepEqual(report, original)
  }
  assert.ok(results.has(1))
  assert.ok([...results].some((count) => count > 2))
})

test('PDF dan PNG memakai lembar identik dengan semua nominal dan total dari service', async () => {
  const report = await getReport()
  const pages = paginateReport(report)
  const html = ['pdf', 'png'].map((format) => renderToStaticMarkup(h(ReportPreview, { report, pages, format, onBack: () => {} })))
  const sheets = html.map((markup) => markup.match(/<article class="report-sheet(?:\s|")[\s\S]*?<\/article>/g))
  assert.equal(sheets[0].length, pages.length)
  assert.deepEqual(sheets[0], sheets[1])
  for (const markup of html) {
    assert.equal((markup.match(/data-transaction-id=/g) || []).length, 50)
    assert.equal((markup.match(/id="report-sheet-summary-heading"/g) || []).length, 1)
    for (const value of ['18.590.700', '10.665.500', '8.771.500', '20.484.700', 'MASJID AL-HIDAYAH', 'Laporan Keuangan · April 2026', 'A4 lanskap']) assert.ok(markup.includes(value))
    assert.doesNotMatch(markup, /Laporan keuangan resmi · diperbarui berkala|Semua halaman ditampilkan|Lebar halaman|unduh langsung|Resume saldo periode/)
    const sheetJoined = sheets[0].join('\n')
    assert.doesNotMatch(sheetJoined, /A4 lanskap|total periode|\d+ transaksi|Halaman \d+ dari \d+|report-sheet-footer|Hal\. 1 \/ 1/i)
    assert.match(sheetJoined, /<th scope="col">Tanggal<\/th><th scope="col">Kategori<\/th><th scope="col">Uraian<\/th><th scope="col">Jumlah<\/th>/)
    assert.match(sheetJoined, /<th id="report-sheet-summary-heading" scope="col">Resume Saldo<\/th><th scope="col">Saldo Awal<\/th><th scope="col">Pemasukan<\/th><th scope="col">Pengeluaran<\/th><th scope="col">Saldo Akhir<\/th>/)
    assert.doesNotMatch(sheetJoined, /<h2\b/)
    assert.match(sheetJoined, /<time dateTime="2026-04-\d{2}">\d{2}\/04\/2026<\/time>/)
    assert.doesNotMatch(markup, /Data contoh pengembangan|bukan laporan produksi|simulasi|mock/i)
    assert.match(markup, /aria-describedby="report-export-status"/)
    assert.doesNotMatch(markup, /Ubah format/)
    assert.match(markup, /class="financial-navigation report-export-back"[^>]*>.*Kembali<\/button>/)
    assert.doesNotMatch(markup, /Kembali ke pilihan format|Kembali ke laporan/)
    const toolbar = markup.match(/class="report-preview-toolbar-actions"[\s\S]*?<\/div>/)?.[0]
    assert.equal((toolbar.match(/<button\b/g) || []).length, 1)
    assert.doesNotMatch(markup, /disabled=""/)
    assert.doesNotMatch(markup, /<canvas|<iframe|download=|blob:|berhasil diunduh/)
  }
})

test('periode kustom dan saldo awal terfilter dipertahankan, termasuk hari tanpa transaksi', async () => {
  const report = await getReport({ startDate: '2026-04-03', endDate: '2026-04-05' })
  const pages = paginateReport(report)
  assert.equal(pages.length, 1)
  const html = renderToStaticMarkup(h(ReportPreview, { report, pages, format: 'pdf' }))
  for (const value of ['3–5 April 2026', '15.445.700', '16.602.700']) assert.ok(html.includes(value))
  assert.equal((html.match(/data-transaction-id=/g) || []).length, 9)
  const singleSheet = html.match(/<article class="report-sheet(?:\s|")[\s\S]*?<\/article>/)[0]
  assert.doesNotMatch(singleSheet, /report-sheet-footer|Hal\. 1 \/ 1|A4 lanskap|total periode/i)
  const empty = await getReport({ startDate: '2026-04-04', endDate: '2026-04-04' })
  const emptyPages = paginateReport(empty)
  assert.equal(emptyPages.length, 1)
  const emptyHtml = renderToStaticMarkup(h(ReportPreview, { report: empty, pages: emptyPages, format: 'png' }))
  assert.ok(emptyHtml.includes('16.815.700'))
  assert.ok(emptyHtml.includes('Tidak ada transaksi pemasukan'))
})

test('periode tidak lengkap tidak dapat menjadi pilihan format atau lembar pratinjau valid', async () => {
  const report = await getReport({ startDate: '2026-03-01', endDate: '2026-04-30' })
  const pages = paginateReport(report)
  assert.deepEqual(pages, [])
  for (const Component of [ReportPreview, ReportFormatPicker]) {
    const html = renderToStaticMarkup(h(Component, { report, pages, format: 'pdf' }))
    assert.match(html, /Pratinjau belum tersedia/)
    assert.doesNotMatch(html, /class="report-sheet"|type="radio"/)
  }
})

test('kartu memilih format yang diberikan dan informasi halaman selalu berasal dari pembagian aktual', async () => {
  const report = await getReport({ startDate: '2026-04-30', endDate: '2026-04-30' })
  const pages = paginateReport(report)
  for (const format of ['pdf', 'png']) {
    const html = renderToStaticMarkup(h(ReportFormatPicker, { report, pages, format }))
    const input = html.match(new RegExp(`<input[^>]*value="${format}"[^>]*>`))?.[0]
    assert.ok(input?.includes('checked=""'))
    assert.ok(html.includes('1 lembar'))
    assert.ok(html.includes('1 Dokumen PDF · 1 Halaman'))
    assert.ok(html.includes('1 Gambar PNG · 1 Halaman'))
    assert.doesNotMatch(html, /unduh langsung|Laporan keuangan resmi · diperbarui berkala/)
  }
  assert.equal(formatReportRange(report.range), '30 April 2026')
  assert.equal(formatReportYear(report.range), '2026')
})

test('ReportSheet menampilkan kategori terpilih pada subjudul dan merender nilai saldo null sebagai tanda hubung', async () => {
  const { default: ReportSheet } = await server.ssrLoadModule('/src/components/ReportSheet.jsx')
  const html = renderToStaticMarkup(h(ReportSheet, {
    report: {
      status: 'ready',
      name: 'Masjid Al-Hidayah',
      range: { startDate: '2026-04-01', endDate: '2026-04-30' },
      categoryLabel: 'Ramadan',
      transactions: [],
      summary: {
        rows: [{ id: 'ramadan', label: 'Ramadan', color: 'purple', openingBalance: null, income: 500000, expense: 100000, closingBalance: null }],
        totals: { openingBalance: null, income: 500000, expense: 100000, closingBalance: null },
        transfers: [],
      },
    },
    page: { number: 1, showSummary: true, incomeStart: 1, expenseStart: 1, income: [], expense: [] },
    pageCount: 1,
  }))
  assert.match(html, /<h3>MASJID AL-HIDAYAH<\/h3>/)
  assert.match(html, /Laporan Keuangan · April 2026 · Kategori: Ramadan/)
  assert.match(html, /<td>—<\/td>/)
  assert.doesNotMatch(html, /report-sheet-footer|A4 lanskap|total periode|transaksi ·|Rekapitulasi per kategori dana|<h2\b/i)

  // Pastikan zebra striping, garis vertikal tipis, dan perataan header/vertical-align tersedia.
  const indexCss = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const downloadCss = readFileSync(new URL('../src/pages/AdminReportDownloadPage.css', import.meta.url), 'utf8')
  assert.match(indexCss, /\.report-sheet-transactions tbody tr:not\(\.report-sheet-empty-row\):nth-child\(even\)/)
  assert.match(indexCss, /\.report-sheet-transactions thead th \{[^}]*text-align:\s*center/)
  assert.match(indexCss, /\.report-sheet-transactions tbody td \{[^}]*vertical-align:\s*top/)
  assert.match(indexCss, /border-right:\s*1px solid rgba\(0, 107, 0, 0\.14\)/)
  assert.match(indexCss, /border-right-color:\s*rgba\(201, 12, 69, 0\.14\)/)
  assert.match(indexCss, /\.report-sheet-column--expense \.report-sheet-transactions tbody td\.report-sheet-cell-amount \{\s*color:\s*#c90c45;/)
  assert.match(downloadCss, /\.admin-download-sheet\[data-section="income"\].*nth-child\(even\)/)
  assert.match(downloadCss, /\.admin-download-sheet\[data-section="expense"\].*nth-child\(even\)/)
  assert.match(downloadCss, /\.admin-download-sheet\[data-section="monthly"\].*nth-child\(even\)/)

  // Multi-halaman menampilkan penanda ringkas Hal. X / Y.
  const multiHtml = renderToStaticMarkup(h(ReportSheet, {
    report: {
      status: 'ready',
      name: 'Masjid Al-Hidayah',
      range: { startDate: '2026-09-01', endDate: '2026-09-29' },
      transactions: [],
      summary: { rows: [], totals: { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 }, transfers: [] },
    },
    page: { number: 1, showSummary: false, incomeStart: 1, expenseStart: 1, income: [], expense: [] },
    pageCount: 2,
  }))
  assert.match(multiHtml, /Hal\. 1 \/ 2/)
  assert.equal(describeSheet({ income: [], expense: [], showSummary: true }), 'Resume saldo periode')
})

test('paginasi adaptif menghitung kategori panjang 2 baris agar tidak meluber ke bawah halaman A4', () => {
  assert.equal(estimateCategoryLines('Kas Masjid'), 1)
  assert.equal(estimateCategoryLines("Kotak Jum'at Berkah"), 1)
  assert.equal(estimateCategoryLines('Kotak Pembangunan & Pemeliharaan'), 2)
  const labels = new Map([['short', 'Kas Masjid'], ['long', 'Kotak Pembangunan & Pemeliharaan']])
  assert.equal(estimateReportRowHeight({ categoryId: 'short' }, labels), REPORT_SHEET_LAYOUT.row)
  assert.equal(estimateReportRowHeight({ categoryId: 'long' }, labels), REPORT_SHEET_LAYOUT.row + REPORT_SHEET_LAYOUT.rowExtraLine)

  const cap = getSheetCapacity(3)
  const makeLongReport = (count) => ({
    status: 'ready',
    transactions: Array.from({ length: count }, (_, i) => ({
      id: `out-${i}`, type: 'expense', date: '2026-04-17', description: `Belanja material ${i}`, categoryId: 'long', amount: 150000,
    })),
    summary: {
      rows: [
        { id: 'short', label: 'Kas Masjid', color: 'green', openingBalance: 0, income: 0, expense: 0, closingBalance: 0 },
        { id: 'long', label: 'Kotak Pembangunan & Pemeliharaan', color: 'orange', openingBalance: 0, income: 0, expense: 0, closingBalance: 0 },
        { id: 'friday', label: "Kotak Jum'at Berkah", color: 'blue', openingBalance: 0, income: 0, expense: 0, closingBalance: 0 },
      ],
      totals: { openingBalance: 0, income: 0, expense: 0, closingBalance: 0 },
      transfers: [],
    },
  })

  // 20 baris 2-line (20 * 28 = 560 <= singleFinalSpace 595.7) muat 1 halaman.
  assert.equal(paginateReport(makeLongReport(20)).length, 1)
  // 28 baris 2-line (28 * 28 = 784) wajib terpecah > 1 halaman dan tiap sisi <= kapasitas tinggi halaman.
  const pages = paginateReport(makeLongReport(28))
  assert.ok(pages.length >= 2)
  for (const page of pages) {
    const budget = pages.length === 1 ? cap.singleFinalSpace : (page.showSummary ? cap.finalSpace : cap.multiSpace)
    const expHeight = page.expense.reduce((sum, item) => sum + estimateReportRowHeight(item, labels), 0)
    assert.ok(expHeight <= budget, `Tinggi ${expHeight} melebihi batas ${budget}`)
  }
  assert.equal(pages.flatMap((p) => p.expense).length, 28)
})
