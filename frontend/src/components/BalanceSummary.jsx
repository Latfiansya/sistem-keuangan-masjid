import { formatReportNumber, formatTransferNote } from '../utils/reportFormatters.js'

const formatAmount = (value) => (value === null || value === undefined ? '—' : formatReportNumber(value))

export default function BalanceSummary({ summary, period, variant = 'screen' }) {
  const isSheet = variant === 'sheet'
  const headingId = isSheet ? 'report-sheet-summary-heading' : 'financial-summary-heading'
  const transferNote = formatTransferNote(summary.transfers)
  return (
    <section className={`financial-summary${isSheet ? ' financial-summary--sheet' : ''}`} aria-labelledby={headingId}>
      {!isSheet && <h2 id={headingId}>Resume Saldo {period}</h2>}
      {!isSheet && <p>Rekapitulasi per kategori dana</p>}
      <div className="financial-summary-scroll" role={isSheet ? undefined : 'region'} aria-label={isSheet ? undefined : 'Tabel ringkasan saldo, dapat digeser pada layar kecil'} tabIndex={isSheet ? undefined : 0}>
        <table className="financial-summary-table">
          <caption className="sr-only">Saldo awal, pemasukan, pengeluaran, dan saldo akhir dalam Rupiah.</caption>
          <thead>{isSheet
            ? <tr><th id={headingId} scope="col">Resume Saldo</th><th scope="col">Saldo Awal</th><th scope="col">Pemasukan</th><th scope="col">Pengeluaran</th><th scope="col">Saldo Akhir</th></tr>
            : <tr><th scope="col">Kategori</th><th scope="col">Saldo awal (Rp)</th><th scope="col">Pemasukan (Rp)</th><th scope="col">Pengeluaran (Rp)</th><th scope="col">Saldo akhir (Rp)</th></tr>
          }</thead>
          <tbody>{summary.rows.map((row) => <tr key={row.id}>
            <th scope="row"><span className={`financial-category financial-category--${row.color || 'green'}`}>{row.label}</span></th>
            <td data-label={isSheet ? undefined : 'Awal'}>{formatAmount(row.openingBalance)}</td><td data-label={isSheet ? undefined : 'Masuk'} className="financial-amount-income">{formatAmount(row.income)}</td><td data-label={isSheet ? undefined : 'Keluar'} className="financial-amount-expense">{formatAmount(row.expense)}</td><td className="financial-closing-balance">{formatAmount(row.closingBalance)}</td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">TOTAL</th><td data-label={isSheet ? undefined : 'Awal'}>{formatAmount(summary.totals.openingBalance)}</td><td data-label={isSheet ? undefined : 'Masuk'} className="financial-amount-income">{formatAmount(summary.totals.income)}</td><td data-label={isSheet ? undefined : 'Keluar'} className="financial-amount-expense">{formatAmount(summary.totals.expense)}</td><td className="financial-closing-balance">{formatAmount(summary.totals.closingBalance)}</td></tr></tfoot>
        </table>
      </div>
      {transferNote && <p className="financial-summary-transfer-note">{transferNote}</p>}
    </section>
  )
}
