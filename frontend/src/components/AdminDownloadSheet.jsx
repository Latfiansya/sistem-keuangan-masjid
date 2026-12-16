import {
  formatReportCompactDate,
  formatReportMonth,
  formatReportNumber,
  formatReportPeriod,
  formatRupiah,
  formatTransferNote,
} from '../utils/reportFormatters.js'
import { adminCategoryColorStyle } from '../utils/adminCategoryColors.js'
import { dataSource } from '../utils/env.js'

const balance = (amount) => (amount === null || amount === undefined ? '—' : formatReportNumber(amount))
const optionalRupiah = (amount) => (amount === null || amount === undefined ? '—' : formatRupiah(amount))

export function AdminDownloadTotals({ document }) {
  return <dl className="admin-download-totals">{[['openingBalance', 'Saldo Awal'], ['income', 'Pemasukan'], ['expense', 'Pengeluaran'], ['closingBalance', 'Saldo Akhir']].map(([id, label]) => <div key={id} className={`admin-download-total--${id}`}><dt>{label}</dt><dd>{document.totals[id] === null ? 'Belum tersedia' : formatRupiah(document.totals[id])}</dd></div>)}</dl>
}

export default function AdminDownloadSheet({ document, page, pageCount, measuring = false }) {
  const ledger = ['income', 'expense'].includes(page.sectionId)
  const monthly = page.sectionId === 'monthly'
  const isSectionFirst = page.isSectionFirst !== false
  const isSectionLast = page.isSectionLast !== false
  const isContinuation = Number(page.sectionPageNumber) > 1
  const rowOffset = Number(page.rowOffset) || 0
  const isSingleMonth = Boolean(
    document.range?.startDate &&
    document.range?.endDate &&
    document.range.startDate.slice(0, 7) === document.range.endDate.slice(0, 7)
  )
  const transactionCount = ledger
    ? document.transactions.filter((item) => item.type === page.sectionId).length
    : document.transactions.length
  const showLedgerTotal = ledger && isSectionLast && page.rows.length > 0 && transactionCount > 0
  const headings = ledger
    ? ['No', 'Tanggal', 'Kategori', 'Uraian', 'Jumlah']
    : [isSingleMonth ? 'No' : 'Bulan', 'Kategori Dana', 'Saldo Awal', 'Pemasukan', 'Pengeluaran', 'Saldo Akhir']

  const rawName = String(document.name || 'Masjid Al-Hidayah Sorolaten').trim()
  const titleText = /sorolaten/i.test(rawName) ? rawName.toUpperCase() : `${rawName} SOROLATEN`.toUpperCase()
  const periodText = `${formatReportPeriod(document.range)}${document.categoryLabel ? ` · Kategori: ${document.categoryLabel}` : ''}`
  const panelTitleBase = ledger
    ? (page.sectionId === 'income' ? 'KAS MASUK' : 'KAS KELUAR')
    : (isSingleMonth ? 'REKAP PER KATEGORI DANA' : 'REKAP BULANAN')
  const panelTitle = `${panelTitleBase}${isContinuation ? ' · Lanjutan' : ''}`
  const panelOpeningText = `Saldo Awal: ${optionalRupiah(document.totals.openingBalance)}`

  const transferNote = monthly ? formatTransferNote(document.transfers) : ''
  const coverageNote = monthly && document.totals.openingBalance === null
    ? 'Saldo awal/akhir sebelum cakupan data tercatat ditampilkan sebagai —.'
    : ''
  const trailingNote = isSectionLast ? [coverageNote, transferNote].filter(Boolean).join(' ') : ''
  const footerText = dataSource === 'mock'
    ? `Data contoh · Bukan laporan resmi masjid${document.sessionChangeCount > 0 ? ` · ${document.sessionChangeCount} perubahan sesi diperhitungkan` : ''} · Nominal dalam Rupiah`
    : 'Laporan Keuangan Masjid Al-Hidayah Sorolaten · Nominal dalam Rupiah'

  return (
    <article
      className={`admin-download-sheet${measuring ? ' admin-download-sheet--measure' : ''}`}
      data-section={page.sectionId}
      aria-label={`Halaman ${page.number} ${page.title}`}
    >
      <header className="admin-download-sheet-header">
        <div className="admin-download-sheet-header-group">
          <img
            src="/assets/masjid-emblem-white.png"
            alt="Logo Masjid Al-Hidayah Sorolaten"
            className="admin-download-sheet-emblem"
          />
          <div className="admin-download-sheet-header-text">
            <h3>{titleText}</h3>
            <p className="admin-download-sheet-doc-title">LAPORAN KEUANGAN</p>
            <p className="admin-download-sheet-period">{periodText}</p>
          </div>
        </div>
      </header>

      <div className="admin-download-sheet-content">
        {monthly && isSectionFirst && (
          <dl className="admin-download-kpi-grid" aria-label="Ringkasan periode">
            <div className="admin-download-kpi-card admin-download-kpi-card--opening">
              <dt>Saldo Awal</dt>
              <dd>{optionalRupiah(document.totals.openingBalance)}</dd>
            </div>
            <div className="admin-download-kpi-card admin-download-kpi-card--income">
              <dt>Total Pemasukan</dt>
              <dd>{formatRupiah(document.totals.income)}</dd>
            </div>
            <div className="admin-download-kpi-card admin-download-kpi-card--expense">
              <dt>Total Pengeluaran</dt>
              <dd>{formatRupiah(document.totals.expense)}</dd>
            </div>
            <div className="admin-download-kpi-card admin-download-kpi-card--closing">
              <dt>Saldo Akhir</dt>
              <dd>{optionalRupiah(document.totals.closingBalance)}</dd>
            </div>
          </dl>
        )}

        <section className="admin-download-panel" aria-label={page.title}>
          <div className={`admin-download-panel-header admin-download-panel-header--${page.sectionId}`}>
            <h4>{panelTitle}</h4>
            <strong>{panelOpeningText}</strong>
          </div>

          <table className={ledger ? 'admin-download-ledger' : `admin-download-balances${isSingleMonth ? ' admin-download-balances--single-month' : ''}`}>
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
                const isFirstInMonth = monthly && !isSingleMonth && !row.total && (!prevRow || prevRow.month !== row.month)
                const isMonthBreak = monthly && !isSingleMonth && !row.total && Boolean(prevRow && prevRow.month !== row.month)
                const rowClass = [
                  row.total && 'admin-download-total-row',
                  isMonthBreak && 'admin-download-month-break',
                ].filter(Boolean).join(' ') || undefined

                const monthlyRowNumber = monthly && isSingleMonth && !row.total
                  ? rowOffset + page.rows.slice(0, index).filter((item) => !item.total).length + 1
                  : null

                const label = (
                  <span
                    className="admin-download-category"
                    style={!row.total ? adminCategoryColorStyle(category.color) : undefined}
                  >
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
                        <td className="admin-download-cell-no">{rowOffset + index + 1}</td>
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
                        {isSingleMonth ? (
                          <td className="admin-download-cell-no">{monthlyRowNumber}</td>
                        ) : (
                          <td className="admin-download-cell-month">
                            {isFirstInMonth ? formatReportMonth(row.month) : ''}
                          </td>
                        )}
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
                  <th scope="row" colSpan={4} className="admin-download-cell-total-label">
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
