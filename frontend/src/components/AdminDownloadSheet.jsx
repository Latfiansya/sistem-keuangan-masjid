import {
  formatReportCompactDate,
  formatReportMonth,
  formatReportNumber,
  formatReportPeriod,
  formatRupiah,
  formatTransferNote,
} from '../utils/reportFormatters.js'
import { dataSource } from '../utils/env.js'

const balance = (amount) => (amount === null || amount === undefined ? '—' : formatReportNumber(amount))

export function AdminDownloadTotals({ document }) {
  return <dl className="admin-download-totals">{[['openingBalance', 'Saldo Awal'], ['income', 'Pemasukan'], ['expense', 'Pengeluaran'], ['closingBalance', 'Saldo Akhir']].map(([id, label]) => <div key={id} className={`admin-download-total--${id}`}><dt>{label}</dt><dd>{document.totals[id] === null ? 'Belum tersedia' : formatRupiah(document.totals[id])}</dd></div>)}</dl>
}

export default function AdminDownloadSheet({ document, page, pageCount, measuring = false }) {
  const ledger = ['income', 'expense'].includes(page.sectionId)
  const monthly = page.sectionId === 'monthly'
  const isSectionLast = page.isSectionLast !== false
  const isContinuation = Number(page.sectionPageNumber) > 1
  const transactionCount = ledger
    ? document.transactions.filter((item) => item.type === page.sectionId).length
    : document.transactions.length
  const showLedgerTotal = ledger && isSectionLast && page.rows.length > 0 && transactionCount > 0
  const headings = ledger
    ? ['Tanggal', 'Kategori', 'Uraian', 'Jumlah']
    : [monthly ? 'Bulan' : 'Periode', 'Kategori Dana', 'Saldo Awal', 'Pemasukan', 'Pengeluaran', 'Saldo Akhir']
  const titleText = String(document.name || 'Masjid Al-Hidayah').toUpperCase()
  const subtitleText = `Laporan Keuangan · ${formatReportPeriod(document.range)}${document.categoryLabel ? ` · Kategori: ${document.categoryLabel}` : ''}`
  const panelTotalText = ledger
    ? `${transactionCount} transaksi · ${formatRupiah(document.totals[page.sectionId])}`
    : `Saldo Akhir: ${document.totals.closingBalance === null ? '—' : formatRupiah(document.totals.closingBalance)}`
  const transferNote = monthly ? formatTransferNote(document.transfers) : ''
  const coverageNote = monthly && document.totals.openingBalance === null
    ? 'Saldo awal/akhir sebelum cakupan data tercatat ditampilkan sebagai —.'
    : ''
  const trailingNote = isSectionLast ? [coverageNote, transferNote].filter(Boolean).join(' ') : ''
  const footerText = dataSource === 'mock'
    ? `Data contoh · Bukan laporan resmi masjid${document.sessionChangeCount > 0 ? ` · ${document.sessionChangeCount} perubahan sesi diperhitungkan` : ''} · Nominal dalam Rupiah`
    : 'Laporan Keuangan Masjid Al-Hidayah · Nominal dalam Rupiah'

  return (
    <article
      className={`admin-download-sheet${measuring ? ' admin-download-sheet--measure' : ''}`}
      data-section={page.sectionId}
      aria-label={`Halaman ${page.number} ${page.title}`}
    >
      <header className="admin-download-sheet-header">
        <h3>{titleText}</h3>
        <p>{subtitleText}</p>
      </header>

      <div className="admin-download-sheet-content">
        <section className="admin-download-panel" aria-label={page.title}>
          <div className={`admin-download-panel-header admin-download-panel-header--${page.sectionId}`}>
            <h4>{page.title}{isContinuation ? ' · Lanjutan' : ''}</h4>
            <strong>{panelTotalText}</strong>
          </div>

          <table className={ledger ? 'admin-download-ledger' : 'admin-download-balances'}>
            <thead>
              <tr>
                {headings.map((heading) => (
                  <th scope="col" key={heading}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.rows.length ? page.rows.map((row, index) => {
                const category = row.kind === 'transaction'
                  ? (document.categories.find((item) => item.id === row.categoryId) || { label: 'Kategori' })
                  : row
                const prevRow = index > 0 ? page.rows[index - 1] : null
                const isFirstInMonth = monthly && !row.total && (!prevRow || prevRow.month !== row.month)
                const isMonthBreak = monthly && !row.total && Boolean(prevRow && prevRow.month !== row.month)
                const rowClass = [
                  row.total && 'admin-download-total-row',
                  isMonthBreak && 'admin-download-month-break',
                ].filter(Boolean).join(' ') || undefined

                const label = (
                  <span className="admin-download-category">
                    {!row.total && <i aria-hidden="true" />}
                    <span>{category.label}</span>
                  </span>
                )

                return (
                  <tr
                    key={row.key}
                    data-export-row={row.key}
                    data-transaction-id={row.kind === 'transaction' ? row.id : undefined}
                    className={rowClass}
                  >
                    {ledger ? (
                      <>
                        <td className="admin-download-cell-date">{formatReportCompactDate(row.date)}</td>
                        <td className="admin-download-cell-category">{label}</td>
                        <td className="admin-download-cell-description">{row.description}</td>
                        <td className={`admin-download-cell-amount admin-download-amount--${row.type}`}>
                          {formatRupiah(row.amount)}
                        </td>
                      </>
                    ) : row.total ? (
                      <>
                        <th scope="row" colSpan={2} className="admin-download-cell-total-label">TOTAL</th>
                        <td className="admin-download-amount--opening">{balance(row.openingBalance)}</td>
                        <td className="admin-download-amount--income">{balance(row.income)}</td>
                        <td className="admin-download-amount--expense">{balance(row.expense)}</td>
                        <td className="admin-download-amount--closing">{balance(row.closingBalance)}</td>
                      </>
                    ) : (
                      <>
                        <td className="admin-download-cell-month">
                          {isFirstInMonth ? formatReportMonth(row.month) : ''}
                        </td>
                        <th scope="row" className="admin-download-cell-category">{label}</th>
                        <td className="admin-download-amount--opening">{balance(row.openingBalance)}</td>
                        <td className="admin-download-amount--income">{balance(row.income)}</td>
                        <td className="admin-download-amount--expense">{balance(row.expense)}</td>
                        <td className="admin-download-amount--closing">{balance(row.closingBalance)}</td>
                      </>
                    )}
                  </tr>
                )
              }) : (
                <tr className="admin-download-empty">
                  <td colSpan={headings.length}>Tidak ada transaksi untuk jenis laporan dan periode ini.</td>
                </tr>
              )}
            </tbody>
            {showLedgerTotal && (
              <tfoot>
                <tr className="admin-download-total-row">
                  <th scope="row" colSpan={3} className="admin-download-cell-total-label">
                    {page.sectionId === 'income' ? 'TOTAL KAS MASUK' : 'TOTAL KAS KELUAR'}
                  </th>
                  <td className={`admin-download-cell-amount admin-download-amount--${page.sectionId}`}>
                    {formatRupiah(document.totals[page.sectionId])}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </section>

        {trailingNote && <p className="admin-download-sheet-note">{trailingNote}</p>}
      </div>

      <footer className="admin-download-sheet-footer">
        <span>{footerText}</span>
        <strong>Hal. {page.number} / {pageCount}</strong>
      </footer>
    </article>
  )
}
