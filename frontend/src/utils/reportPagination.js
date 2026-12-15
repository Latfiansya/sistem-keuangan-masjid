import { formatTransferNote } from './reportFormatters.js'

// Ukuran piksel CSS pada 96 dpi, sebanding dengan A4 lanskap 297 × 210 mm.
export const REPORT_SHEET_LAYOUT = Object.freeze({
  width: 1122.52, height: 793.7, padding: 16, header: 28, gap: 6,
  columnHeader: 19, columnLabels: 16, row: 17, rowExtraLine: 11, categoryCharsPerLine: 20,
  footer: 12, footerGap: 5,
  summaryGap: 8, summaryHeading: 0, summaryTitleGap: 0, summaryHeader: 17, summaryRow: 17,
  summaryBorder: 2,
  transferNoteGap: 4, transferNoteLine: 10, transferNoteCharsPerLine: 220,
})

// Estimasi jumlah baris nama kategori pada kolom Kategori lanskap (word-wrap deterministik).
export function estimateCategoryLines(label, charsPerLine = REPORT_SHEET_LAYOUT.categoryCharsPerLine) {
  const text = String(label ?? '').trim()
  if (!text) return 1
  const limit = Math.max(8, Number(charsPerLine) || REPORT_SHEET_LAYOUT.categoryCharsPerLine)
  let lines = 1
  let lineLength = 0
  for (const word of text.split(/\s+/)) {
    if (!word) continue
    if (word.length > limit) {
      if (lineLength > 0) {
        lines += 1
        lineLength = 0
      }
      lines += Math.floor((word.length - 1) / limit)
      lineLength = ((word.length - 1) % limit) + 1
      continue
    }
    if (lineLength === 0) {
      lineLength = word.length
    } else if (lineLength + 1 + word.length <= limit) {
      lineLength += 1 + word.length
    } else {
      lines += 1
      lineLength = word.length
    }
  }
  return lines
}

// Estimasi tinggi baris transaksi aktual (17px untuk 1 baris, +11px per baris bungkus kategori tambahan).
export function estimateReportRowHeight(item, categoryLabels = new Map()) {
  const layout = REPORT_SHEET_LAYOUT
  const label = categoryLabels instanceof Map
    ? (categoryLabels.get(item?.categoryId) ?? '')
    : (categoryLabels?.[item?.categoryId] ?? '')
  const lines = estimateCategoryLines(label, layout.categoryCharsPerLine)
  return layout.row + Math.max(0, lines - 1) * layout.rowExtraLine
}

// Tinggi catatan transfer internal di bawah resume saldo (0 bila tidak ada transfer pada periode).
export function getTransferNoteHeight(transfers = []) {
  const note = formatTransferNote(transfers)
  if (!note) return 0
  const layout = REPORT_SHEET_LAYOUT
  return layout.transferNoteGap + Math.ceil(note.length / layout.transferNoteCharsPerLine) * layout.transferNoteLine
}

export function getSheetCapacity(categoryCount, summaryExtra = 0) {
  const layout = REPORT_SHEET_LAYOUT
  // Kurangi 2px untuk border atas/bawah panel kolom transaksi agar tidak pernah melampaui tepi kertas.
  const baseSpace = layout.height - 2 * layout.padding - layout.header - layout.gap - layout.columnHeader - layout.columnLabels - 2
  const multiSpace = baseSpace - layout.footer - layout.footerGap
  const summaryHeight = layout.summaryHeading + layout.summaryTitleGap + layout.summaryHeader + (categoryCount + 1) * layout.summaryRow + layout.summaryBorder + summaryExtra
  const finalSpace = multiSpace - layout.summaryGap - summaryHeight
  const singleFinalSpace = baseSpace - layout.summaryGap - summaryHeight
  const regular = Math.floor(multiSpace / layout.row)
  const final = Math.floor(finalSpace / layout.row)
  const singleFinal = Math.floor(singleFinalSpace / layout.row)
  if (regular < 1 || final < 0 || singleFinal < 0) throw new Error('Ringkasan terlalu panjang untuk satu lembar laporan.')
  return { regular, final, singleFinal, summaryHeight, baseSpace, multiSpace, finalSpace, singleFinalSpace }
}

function takeRowsByHeight(items, start, maxHeight, categoryLabels, minCount = 0) {
  let used = 0
  let count = 0
  while (start + count < items.length) {
    const height = estimateReportRowHeight(items[start + count], categoryLabels)
    if (used + height > maxHeight && count >= minCount) break
    used += height
    count += 1
  }
  return count
}

export function paginateReport(report) {
  if (report?.status !== 'ready' || !report.summary) return []
  const income = report.transactions.filter((item) => item.type === 'income')
  const expense = report.transactions.filter((item) => item.type === 'expense')
  const categoryLabels = new Map(report.summary.rows.map((row) => [row.id, row.label]))
  const capacity = getSheetCapacity(report.summary.rows.length, getTransferNoteHeight(report.summary.transfers))
  const fitsAll = (incStart, expStart, maxHeight) => (
    takeRowsByHeight(income, incStart, maxHeight, categoryLabels) === income.length - incStart
    && takeRowsByHeight(expense, expStart, maxHeight, categoryLabels) === expense.length - expStart
  )

  if (fitsAll(0, 0, capacity.singleFinalSpace)) {
    return [{
      number: 1, showSummary: true, incomeStart: 1, expenseStart: 1,
      income: income.map((item) => ({ ...item })),
      expense: expense.map((item) => ({ ...item })),
    }]
  }

  const pages = []
  let incOffset = 0
  let expOffset = 0
  let summaryPlaced = false
  while (incOffset < income.length || expOffset < expense.length) {
    if (fitsAll(incOffset, expOffset, capacity.finalSpace)) {
      pages.push({
        number: pages.length + 1, showSummary: true,
        incomeStart: incOffset + 1, expenseStart: expOffset + 1,
        income: income.slice(incOffset).map((item) => ({ ...item })),
        expense: expense.slice(expOffset).map((item) => ({ ...item })),
      })
      summaryPlaced = true
      break
    }
    // Isi setiap sisi halaman non-terakhir secara greedy hingga penuh sesuai estimasi tinggi baris.
    const incCount = incOffset < income.length
      ? takeRowsByHeight(income, incOffset, capacity.multiSpace, categoryLabels, 1)
      : 0
    const expCount = expOffset < expense.length
      ? takeRowsByHeight(expense, expOffset, capacity.multiSpace, categoryLabels, 1)
      : 0
    pages.push({
      number: pages.length + 1, showSummary: false,
      incomeStart: incOffset + 1, expenseStart: expOffset + 1,
      income: income.slice(incOffset, incOffset + incCount).map((item) => ({ ...item })),
      expense: expense.slice(expOffset, expOffset + expCount).map((item) => ({ ...item })),
    })
    incOffset += incCount
    expOffset += expCount
  }

  if (!summaryPlaced) {
    pages.push({
      number: pages.length + 1, showSummary: true,
      incomeStart: incOffset + 1, expenseStart: expOffset + 1,
      income: [], expense: [],
    })
  }
  return pages
}

export function describeSheet(page) {
  return [['Pemasukan', page.income, page.incomeStart], ['Pengeluaran', page.expense, page.expenseStart]]
    .filter(([, items]) => items.length)
    .map(([label, items, start]) => `${label} ${start}–${start + items.length - 1}`)
    .concat(page.showSummary ? ['Resume saldo periode'] : [])
    .join(' · ')
}
