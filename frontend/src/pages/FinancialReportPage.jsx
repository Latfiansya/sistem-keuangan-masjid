import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import { Link } from 'react-router'
import FinancialTable from '../components/FinancialTable.jsx'
import BalanceSummary from '../components/BalanceSummary.jsx'
import CustomSelect from '../components/CustomSelect.jsx'
import ReportAccessPanel from '../components/ReportAccessPanel.jsx'
import ReportFormatPicker from '../components/ReportFormatPicker.jsx'
import ReportPreview from '../components/ReportPreview.jsx'
import { getPublicContent } from '../services/publicContentService.js'
import {
  getReport,
  hasMockReportAccess,
  isPublicReportDisabledError,
  isPublicReportEnabled,
  isReportAccessRequiredError,
  PUBLIC_REPORT_DISABLED_MESSAGE,
} from '../services/reportService.js'
import { dataSource } from '../utils/env.js'
import { DEFAULT_REPORT_RANGE, getMonthRange } from '../utils/reportCalculations.js'
import { formatReportMonth, formatReportPeriod, formatReportYear } from '../utils/reportFormatters.js'
import { paginateReport } from '../utils/reportPagination.js'

const isMockSource = dataSource === 'mock'

export default function FinancialReportPage() {
  const [accessState, setAccessState] = useState(() => (
    isMockSource ? (hasMockReportAccess() ? 'granted' : 'locked') : 'checking'
  ))
  const [view, setView] = useState('report')
  const [format, setFormat] = useState('pdf')
  const [range, setRange] = useState(() => (isMockSource ? { ...DEFAULT_REPORT_RANGE } : undefined))
  const [mosqueName, setMosqueName] = useState('Masjid Al-Hidayah')
  const [reportState, setReportState] = useState({ report: null, loading: true, error: '' })
  const heading = useRef(null)
  const shouldFetchReport = accessState === 'checking' || accessState === 'granted'

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus()
  }, [view, accessState])

  useEffect(() => {
    const controller = new AbortController()
    getPublicContent({ signal: controller.signal })
      .then((content) => {
        if (controller.signal.aborted) return
        if (content?.name) setMosqueName(content.name)
        if (!isPublicReportEnabled(content)) setAccessState('disabled')
      })
      .catch(() => { /* fallback tetap mengandalkan hasil endpoint laporan */ })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!shouldFetchReport) return
    const controller = new AbortController()
    const params = range ? { ...range, signal: controller.signal } : { signal: controller.signal }
    getReport(params)
      .then((report) => {
        if (controller.signal.aborted) return
        setAccessState('granted')
        setReportState({ report, loading: false, error: '' })
      })
      .catch((cause) => {
        if (controller.signal.aborted) return
        if (isPublicReportDisabledError(cause)) {
          setAccessState('disabled')
          setReportState({ report: null, loading: false, error: '' })
          return
        }
        if (isReportAccessRequiredError(cause)) {
          setAccessState('locked')
          setReportState({ report: null, loading: false, error: '' })
          return
        }
        setAccessState('granted')
        setReportState((previous) => ({ ...previous, loading: false, error: cause.message }))
      })
    return () => controller.abort()
  }, [range, shouldFetchReport])

  function handleAccessGranted() {
    setReportState({ report: null, loading: true, error: '' })
    setAccessState('granted')
  }

  const { report, loading, error } = reportState
  const activeRange = range ?? report?.range ?? null
  const pages = useMemo(() => paginateReport(report), [report])
  const canPreview = !loading && !error && pages.length > 0
  const period = activeRange ? formatReportPeriod(activeRange) : 'Periode Terbaru'
  const year = activeRange ? formatReportYear(activeRange) : ''
  const selectedMonth = activeRange?.startDate?.slice(0, 7) ?? activeRange?.endDate?.slice(0, 7) ?? ''
  const rawMonths = report?.months
  const availableMonths = useMemo(() => {
    const list = Array.isArray(rawMonths) && rawMonths.length
      ? rawMonths
      : (isMockSource ? ['2026-04'] : [])
    return [...new Set(list)].sort((a, b) => b.localeCompare(a))
  }, [rawMonths])

  function handleMonthChange(nextMonth) {
    if (!nextMonth || nextMonth === selectedMonth) return
    const nextRange = getMonthRange(nextMonth)
    setReportState((previous) => ({ ...previous, loading: true, error: '' }))
    setRange(nextRange)
  }

  if (accessState === 'disabled') {
    return (
      <main className="report-page report-page--opened">
        <div className="financial-report">
          <header className="financial-header">
            <Link to="/" className="financial-navigation"><ArrowLeft aria-hidden="true" />Beranda</Link>
            <div className="financial-header-identity"><h1 ref={heading} tabIndex={-1}>Laporan Keuangan</h1><p>{mosqueName}</p></div>
          </header>
          <section className="financial-status" role="status" aria-live="polite">
            <p>{PUBLIC_REPORT_DISABLED_MESSAGE}</p>
            <p><Link to="/" className="financial-navigation"><ArrowLeft aria-hidden="true" />Kembali ke Beranda</Link></p>
          </section>
        </div>
      </main>
    )
  }

  if (accessState === 'locked') {
    return (
      <main className="report-page">
        <ReportAccessPanel onAccessGranted={handleAccessGranted} backTo="/" />
      </main>
    )
  }

  if (accessState === 'checking') {
    return (
      <main className="report-page report-page--opened">
        <div className="financial-report">
          <header className="financial-header">
            <Link to="/" className="financial-navigation"><ArrowLeft aria-hidden="true" />Beranda</Link>
            <div className="financial-header-identity"><h1 ref={heading} tabIndex={-1}>Laporan Keuangan</h1><p>{mosqueName}</p></div>
          </header>
          <p role="status" className="financial-status">Memeriksa akses laporan keuangan…</p>
        </div>
      </main>
    )
  }

  if (canPreview && view !== 'report') {
    return <main className="report-page report-page--opened">{view === 'format' ? <ReportFormatPicker report={report} pages={pages} format={format} onFormatChange={setFormat} onBack={() => setView('report')} onNext={() => setView('preview')} headingRef={heading} /> : <ReportPreview report={report} pages={pages} format={format} onFormatChange={setFormat} onBack={() => setView('format')} headingRef={heading} />}</main>
  }

  return (
    <main className="report-page report-page--opened">
      <div className="financial-report">
        <header className="financial-header">
          <Link to="/" className="financial-navigation"><ArrowLeft aria-hidden="true" />Beranda</Link>
          <div className="financial-header-identity"><h1 ref={heading} tabIndex={-1}>Laporan Keuangan{year ? ` ${year}` : ''}</h1><p>{report?.name ?? mosqueName}</p></div>
          <div className="financial-export"><button type="button" className="financial-navigation" disabled={!canPreview} onClick={() => { if (canPreview) setView('format') }} aria-describedby={!canPreview ? 'financial-export-status' : undefined}><Download aria-hidden="true" />Unduh</button>{!canPreview && <small id="financial-export-status">Pratinjau belum tersedia.</small>}</div>
        </header>

        <section className="financial-filters" aria-labelledby="financial-detail-heading">
          <div className="financial-filters-header">
            <h2 id="financial-detail-heading">Detail {period}</h2>
            <p>Rincian pemasukan, pengeluaran, dan resume saldo bulan berjalan</p>
          </div>
          <div className="financial-month">
            <span>Pilih Bulan:</span>
            <CustomSelect
              id="financial-month-select"
              name="reportMonth"
              compact
              disabled={!availableMonths.length}
              ariaLabel="Pilih bulan laporan"
              placeholder="Pilih bulan"
              value={selectedMonth}
              options={availableMonths.map((month) => ({ value: month, label: formatReportMonth(month) }))}
              onChange={handleMonthChange}
            />
          </div>
        </section>

        <div className="financial-results" aria-busy={loading}>
          {loading ? <p role="status" className="financial-status">Memuat laporan keuangan…</p> : error ? <p role="alert" className="financial-status">{error}</p> : !report ? <p role="status" className="financial-status">Laporan belum tersedia.</p> : report.status === 'unavailable' ? <p role="status" className="financial-status">{report.message}</p> : <>
            <div className="financial-transactions-grid">{['income', 'expense'].map((type) => <FinancialTable key={type} type={type} transactions={report.transactions.filter((item) => item.type === type)} subtotal={report.summary.totals[type]} categories={report.summary.rows} />)}</div>
            <BalanceSummary summary={report.summary} period={formatReportPeriod(report.range)} />
          </>}
        </div>
      </div>
    </main>
  )
}
