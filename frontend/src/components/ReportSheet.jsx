import BalanceSummary from './BalanceSummary.jsx'
import { formatReportCompactDate, formatReportPeriod, formatRupiah } from '../utils/reportFormatters.js'
import { REPORT_SHEET_LAYOUT } from '../utils/reportPagination.js'

export default function ReportSheet({ report, page, pageCount }) {
  const layout = REPORT_SHEET_LAYOUT
  const style = Object.fromEntries(Object.entries(layout).map(([key, value]) => [`--sheet-${key}`, `${value}px`]))
  const period = formatReportPeriod(report.range)
  const titleText = String(report.name || 'Masjid Al-Hidayah').toUpperCase()
  const subtitleText = `Laporan Keuangan · ${period}${report.categoryLabel ? ` · Kategori: ${report.categoryLabel}` : ''}`
  const isMultiPage = pageCount > 1
  return (
    <article className={`report-sheet${isMultiPage ? ' report-sheet--multipage' : ''}`} style={style} aria-label={`Lembar laporan ${page.number} dari ${pageCount}`}>
      <header className="report-sheet-header">
        <h3>{titleText}</h3>
        <p>{subtitleText}</p>
      </header>
      <div className="report-sheet-columns">
        {['income', 'expense'].map((type) => {
          const title = type === 'income' ? 'Pemasukan' : 'Pengeluaran'
          const totalCount = report.transactions.filter((item) => item.type === type).length
          return <section className={`report-sheet-column report-sheet-column--${type}`} key={type} aria-label={title}>
            <div className="report-sheet-column-header">
              <h4>{title}</h4>
              <strong>{formatRupiah(report.summary.totals[type])}</strong>
            </div>
            <table className="report-sheet-transactions">
              <caption className="sr-only">{title} pada lembar {page.number}</caption>
              <colgroup>
                <col className="report-sheet-col-date" />
                <col className="report-sheet-col-category" />
                <col className="report-sheet-col-description" />
                <col className="report-sheet-col-amount" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Tanggal</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">Uraian</th>
                  <th scope="col">Jumlah</th>
                </tr>
              </thead>
              <tbody>{page[type].length ? page[type].map((item) => {
                const category = report.summary.rows.find((entry) => entry.id === item.categoryId) || { label: 'Kategori', color: 'green' }
                return <tr key={item.id} data-transaction-id={item.id}>
                  <td className="report-sheet-cell-date"><time dateTime={item.date}>{formatReportCompactDate(item.date)}</time></td>
                  <td className="report-sheet-cell-category"><span className={`financial-category financial-category--${category.color || 'green'} report-sheet-category`} title={category.label}>{category.label}</span></td>
                  <td className="report-sheet-cell-description" title={item.description}>{item.description}</td>
                  <td className="report-sheet-cell-amount">{formatRupiah(item.amount)}</td>
                </tr>
              }) : <tr className="report-sheet-empty-row"><td colSpan={4}><div className="report-sheet-empty"><strong>{page.number > 1 && totalCount ? `Tidak ada lanjutan ${title.toLowerCase()}` : `Tidak ada transaksi ${title.toLowerCase()}`}</strong><p>{totalCount ? 'Seluruh transaksi tercantum pada halaman sebelumnya.' : 'Tidak ada transaksi pada rentang ini.'}</p></div></td></tr>}</tbody>
            </table>
          </section>
        })}
      </div>
      {page.showSummary && <BalanceSummary summary={report.summary} period={period} variant="sheet" />}
      {isMultiPage && <footer className="report-sheet-footer"><strong>Hal. {page.number} / {pageCount}</strong></footer>}
    </article>
  )
}
