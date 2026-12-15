import { formatTransferNote } from './reportFormatters.js'

// Ukuran piksel CSS pada 96 dpi, sebanding dengan A4 lanskap 297 × 210 mm.
export const REPORT_SHEET_LAYOUT = Object.freeze({
  width: 1122.52, height: 793.7, padding: 18, header: 34, gap: 8,
  columnHeader: 28, columnLabels: 15, row: 24, footer: 12, footerGap: 6,
  summaryGap: 10, summaryHeading: 18, summaryTitleGap: 4, summaryHeader: 20, summaryRow: 21,
  transferNoteGap: 4, transferNoteLine: 10, transferNoteCharsPerLine: 220,
})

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
  const summaryHeight = layout.summaryHeading + layout.summaryTitleGap + layout.summaryHeader + (categoryCount + 1) * layout.summaryRow + summaryExtra
  const regular = Math.floor(multiSpace / layout.row)
  const final = Math.floor((multiSpace - layout.summaryGap - summaryHeight) / layout.row)
  const singleFinal = Math.floor((baseSpace - layout.summaryGap - summaryHeight) / layout.row)
  if (regular < 1 || final < 0 || singleFinal < 0) throw new Error('Ringkasan terlalu panjang untuk satu lembar laporan.')
  return { regular, final, singleFinal, summaryHeight }
}

export function paginateReport(report) {
  if (report?.status !== 'ready' || !report.summary) return []
  const income = report.transactions.filter((item) => item.type === 'income')
  const expense = report.transactions.filter((item) => item.type === 'expense')
  const capacity = getSheetCapacity(report.summary.rows.length, getTransferNoteHeight(report.summary.transfers))
  const longest = Math.max(income.length, expense.length)
  const count = longest <= capacity.singleFinal ? 1 : Math.ceil((longest - capacity.final) / capacity.regular) + 1
  const lastLimit = count === 1 ? capacity.singleFinal : capacity.final
  let offset = 0
  return Array.from({ length: count }, (_, index) => {
    const showSummary = index === count - 1
    const remaining = longest - offset
    const size = showSummary ? lastLimit : remaining > capacity.regular ? capacity.regular : Math.max(1, remaining - lastLimit)
    const page = {
      number: index + 1, showSummary, incomeStart: offset + 1, expenseStart: offset + 1,
      income: income.slice(offset, offset + size).map((item) => ({ ...item })),
      expense: expense.slice(offset, offset + size).map((item) => ({ ...item })),
    }
    offset += size
    return page
  })
}

export function describeSheet(page) {
  return [['Pemasukan', page.income, page.incomeStart], ['Pengeluaran', page.expense, page.expenseStart]]
    .filter(([, items]) => items.length)
    .map(([label, items, start]) => `${label} ${start}–${start + items.length - 1}`)
    .concat(page.showSummary ? ['Resume saldo periode'] : [])
    .join(' · ')
}
