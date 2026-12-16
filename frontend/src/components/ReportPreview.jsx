import { useEffect, useRef, useState } from 'react'
import { FileText, Images } from 'lucide-react'
import ReportExportLayout, { ReportPaginationNotice } from './ReportExportLayout.jsx'
import ReportSheet from './ReportSheet.jsx'
import { formatReportRange, formatReportPeriod } from '../utils/reportFormatters.js'
import { REPORT_SHEET_LAYOUT } from '../utils/reportPagination.js'
import { createReportExport, downloadReportFile, getReportExportName } from '../services/reportExportService.js'

export default function ReportPreview({ report, pages, format, onFormatChange, onBack, headingRef }) {
  const [availableWidth, setAvailableWidth] = useState(0)
  const sheetsContainer = useRef(null)
  const exportController = useRef(null)
  const [exportState, setExportState] = useState({ busy: false, message: '', error: '' })
  useEffect(() => () => exportController.current?.abort(), [])
  useEffect(() => {
    const container = sheetsContainer.current
    if (!container) return
    const initialWidth = container.clientWidth
    if (initialWidth > 0) setAvailableWidth(initialWidth)
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setAvailableWidth(entry.contentRect.width)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const isNarrowViewport = Boolean(availableWidth && availableWidth < 680)
  const scale = availableWidth
    ? (isNarrowViewport
      ? Math.max(0.56, Math.min(0.66, (availableWidth * 1.95) / REPORT_SHEET_LAYOUT.width))
      : Math.min(1, availableWidth / REPORT_SHEET_LAYOUT.width))
    : 1

  useEffect(() => {
    const container = sheetsContainer.current
    if (!container) return
    for (const scroller of container.querySelectorAll('.report-sheet-scroll')) {
      scroller.scrollLeft = 0
    }
  }, [pages, format, scale])

  function changeFormat(nextFormat) {
    if (exportController.current) return
    onFormatChange(nextFormat)
    setExportState({ busy: false, message: '', error: '' })
  }

  async function handleExport() {
    if (exportController.current) return
    const controller = new AbortController()
    exportController.current = controller
    setExportState({ busy: true, message: 'Menyiapkan ekspor laporan…', error: '' })
    try {
      const file = await createReportExport({
        report,
        pages,
        format,
        sheets: [...sheetsContainer.current.querySelectorAll('.report-sheet')],
        signal: controller.signal,
        onProgress: (message) => { if (!controller.signal.aborted) setExportState({ busy: true, message, error: '' }) },
      })
      controller.signal.throwIfAborted()
      downloadReportFile(file)
      setExportState({ busy: false, message: `Berkas ${file.filename} telah dibuat; unduhan dimulai. Periksa unduhan browser.`, error: '' })
    } catch (cause) {
      if (!controller.signal.aborted) setExportState({ busy: false, message: '', error: `Ekspor gagal. ${cause.message} Silakan coba lagi.` })
    } finally {
      exportController.current = null
    }
  }

  if (!pages.length || report?.status !== 'ready') return <p role="status">Pratinjau belum tersedia untuk periode ini.</p>
  const count = pages.length
  const period = formatReportPeriod(report.range)
  const isPdf = format === 'pdf'
  const { busy, message, error } = exportState
  const downloadLabel = busy ? 'Mengekspor…' : isPdf ? `Unduh PDF · ${count} Halaman` : count > 1 ? `Unduh ZIP · ${count} PNG` : 'Unduh PNG'
  const filename = getReportExportName(report.range, format, count)
  const exportDescription = isPdf
    ? 'PDF berbasis gambar · teks belum dapat diseleksi.'
    : count > 1
      ? `1 ZIP berisi ${count} Gambar PNG, masing-masing 1 halaman.`
      : '1 Gambar PNG · 1 Halaman.'

  return (
    <ReportExportLayout report={report} headingRef={headingRef} step={2} onBack={onBack} busy={busy} title="Pratinjau sebelum unduh" description={`Periksa ${count} lembar laporan ${period} sebelum mengunduh.`}>
      <div className="report-preview-toolbar">
        <div className="report-preview-format">
          <small>Format unduhan</small>
          <div>
            {[['pdf', FileText], ['png', Images]].map(([id, Icon]) => (
              <button key={id} type="button" aria-pressed={format === id} className={format === id ? 'is-selected' : ''} disabled={busy} onClick={() => changeFormat(id)}>
                <Icon aria-hidden="true" />
                {id.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="report-preview-meta">
          <strong>{isPdf ? `1 Dokumen PDF · ${count} Halaman` : `${count} Gambar PNG${count > 1 ? ' dalam ZIP' : ''}`}</strong>
          <p>{exportDescription}</p>
          <small>A4 lanskap · 297 × 210 mm · {formatReportRange(report.range)}</small>
        </div>
        <div className="report-preview-toolbar-actions" aria-busy={busy}>
          <button type="button" className="export-button export-button--primary" onClick={handleExport} disabled={busy} aria-describedby="report-export-status">{downloadLabel}</button>
        </div>
      </div>
      <p id="report-export-status" className={`report-export-status${error ? ' report-export-status--error' : ''}`} role={error ? 'alert' : 'status'}>{error || message}</p>
      <ReportPaginationNotice />
      <div className="report-preview-workspace">
        <header className="report-preview-workspace-header">
          <div>
            <p className="report-preview-filename">Nama berkas: <strong>{filename}</strong></p>
          </div>
          <span>A4 lanskap</span>
        </header>
        {isNarrowViewport && <p className="report-preview-scroll-hint">Geser lembar ke samping untuk membaca seluruh isi.</p>}
        <div className="report-preview-sheets" ref={sheetsContainer}>
          {pages.map((page) => (
            <section key={page.number} className="report-preview-page">
              <div className="report-preview-page-label">
                <h3>{isPdf ? `Halaman ${page.number} dari ${count}` : `Gambar ${page.number} dari ${count} · Halaman ${page.number}`}</h3>
              </div>
              <div className="report-sheet-scroll" role="region" tabIndex={0} aria-label={`Pratinjau lembar ${page.number}, dapat digeser`}>
                <div
                  className="report-sheet-size"
                  style={{
                    width: `${Math.round(REPORT_SHEET_LAYOUT.width * scale)}px`,
                    height: `${Math.round(REPORT_SHEET_LAYOUT.height * scale)}px`,
                    '--report-preview-scale': scale,
                  }}
                >
                  <ReportSheet report={report} page={page} pageCount={count} />
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
      <div className="report-export-actions">
        <div>
          <p>{isPdf ? `1 Dokumen PDF · ${count} Halaman` : count > 1 ? `1 ZIP berisi ${count} Gambar PNG` : '1 Gambar PNG'}</p>
          <button type="button" className="export-button export-button--primary" onClick={handleExport} disabled={busy} aria-describedby="report-export-status">{downloadLabel}</button>
        </div>
      </div>
    </ReportExportLayout>
  )
}
