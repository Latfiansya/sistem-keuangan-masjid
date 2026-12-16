import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  Ban,
  CheckCircle2,
  CircleAlert,
  Download,
  Eye,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Search,
  Share2,
  TriangleAlert,
  X,
} from 'lucide-react'
import AdminReceiptForm from '../components/AdminReceiptForm.jsx'
import ReceiptDocument from '../components/ReceiptDocument.jsx'
import {
  canShareReceiptFile,
  createReceiptPng,
  shareReceiptPngFile,
} from '../services/adminReceiptExportService.js'
import { cancelAdminReceipt, createAdminReceipt, getAdminReceipts, updateAdminReceipt } from '../services/adminReceiptService.js'
import { downloadReportFile } from '../services/reportExportService.js'
import { dataSource } from '../utils/env.js'
import { buildReceiptSearchIndex, filterReceipts } from '../utils/receiptSearch.js'
import { formatRupiah } from '../utils/reportFormatters.js'
import '../components/AdminModalDialog.css'
import './AdminReceiptPage.css'

const RECEIPT_BASE_WIDTH = 1200
const RECEIPT_BASE_HEIGHT = 410
const RECEIPT_MOBILE_READABLE_WIDTH = 760

// Modal pratinjau kwitansi 1200 x 410 px dengan skala responsif, scroll/zoom halus di HP, serta aksi Unduh & Bagikan.
export function ReceiptPreviewDialog({
  receipt,
  supportsShare = false,
  exportingAction = '',
  statusToast = null,
  onDownload,
  onShare,
  onClose,
  returnFocusRef,
  fallbackFocusRef,
}) {
  const dialogRef = useRef(null)
  const viewportRef = useRef(null)
  const [viewportWidth, setViewportWidth] = useState(960)
  const [zoomed, setZoomed] = useState(false)
  const [isNarrow, setIsNarrow] = useState(false)
  const exporting = Boolean(exportingAction)
  const cancelled = receipt?.status === 'Dibatalkan'
  const issued = Boolean(receipt?.number)

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef?.current
    const fallback = fallbackFocusRef?.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (typeof dialog?.showModal === 'function') dialog.showModal()
    dialog?.querySelector('.admin-receipt-preview-close')?.focus({ preventScroll: true })
    return () => {
      if (typeof dialog?.close === 'function' && dialog.open) dialog.close()
      document.body.style.overflow = overflow
      const target = trigger?.isConnected ? trigger : fallback
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
  }, [returnFocusRef, fallbackFocusRef])

  useEffect(() => {
    const node = viewportRef.current
    if (!node) return undefined
    const measure = () => {
      const style = window.getComputedStyle(node)
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
      const innerWidth = Math.max(240, node.clientWidth - padX)
      setViewportWidth(innerWidth)
      setIsNarrow(window.innerWidth <= 767)
    }
    measure()
    if (typeof ResizeObserver !== 'function') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const fitScale = Math.min(1, viewportWidth / RECEIPT_BASE_WIDTH)
  const readableScale = Math.min(1, Math.max(fitScale, RECEIPT_MOBILE_READABLE_WIDTH / RECEIPT_BASE_WIDTH))
  const scale = isNarrow ? (zoomed ? fitScale : readableScale) : (zoomed ? 1 : fitScale)
  const scaledWidth = Math.round(RECEIPT_BASE_WIDTH * scale)
  const scaledHeight = Math.round(RECEIPT_BASE_HEIGHT * scale)
  const canToggleZoom = isNarrow ? readableScale - fitScale > 0.03 : fitScale < 0.98
  const isScrollable = scaledWidth > viewportWidth + 2

  return (
    <dialog
      ref={dialogRef}
      className="admin-receipt-preview-dialog"
      aria-labelledby="admin-receipt-preview-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
    >
      <header className="admin-receipt-preview-header">
        <div className="admin-receipt-preview-heading">
          <h2 id="admin-receipt-preview-title">
            {issued ? `Kwitansi No. ${receipt.number}` : 'Pratinjau Draf Kwitansi'}
          </h2>
          <p>
            {receipt.type === 'pengeluaran' ? 'Pengeluaran' : 'Pemasukan'} · {receipt.payer} · {formatRupiah(Number(receipt.amount))}
          </p>
        </div>
        <div className="admin-receipt-preview-header-actions">
          {canToggleZoom && (
            <button
              type="button"
              className="admin-receipt-preview-zoom"
              onClick={() => setZoomed((previous) => !previous)}
              aria-pressed={zoomed}
            >
              {isNarrow
                ? (zoomed ? <><Maximize2 size={14} aria-hidden="true" />Perbesar</> : <><Minimize2 size={14} aria-hidden="true" />Pas layar</>)
                : (zoomed ? <><Minimize2 size={14} aria-hidden="true" />Pas layar</> : <><Maximize2 size={14} aria-hidden="true" />100%</>)}
            </button>
          )}
          <button
            type="button"
            className="admin-receipt-preview-close"
            aria-label="Tutup pratinjau kwitansi"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="admin-receipt-preview-body">
        {cancelled && (
          <p className="admin-receipt-preview-alert admin-receipt-preview-alert--cancelled" role="status">
            <Ban size={16} aria-hidden="true" />
            Kwitansi ini sudah dibatalkan sehingga tidak berlaku dan tidak dapat diunduh.
          </p>
        )}
        {!issued && !cancelled && (
          <p className="admin-receipt-preview-alert admin-receipt-preview-alert--draft" role="status">
            <CircleAlert size={16} aria-hidden="true" />
            Mode simulasi lokal — draf belum tersimpan ke server dan belum memiliki nomor resmi.
          </p>
        )}
        <div
          ref={viewportRef}
          className={`admin-receipt-preview-viewport${isScrollable ? ' is-scrollable' : ''}`}
          tabIndex={isScrollable ? 0 : undefined}
          aria-label="Area pratinjau kartu kwitansi"
        >
          <div
            className="admin-receipt-preview-frame"
            style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
          >
            <div
              className="admin-receipt-preview-scaler"
              style={{ transform: `scale(${scale})` }}
            >
              <ReceiptDocument receipt={receipt} />
            </div>
          </div>
        </div>
        {isScrollable && (
          <p className="admin-receipt-preview-hint">
            Geser ke kanan/kiri untuk melihat seluruh isi kwitansi, atau pilih Pas layar.
          </p>
        )}
        {statusToast && (
          <p
            className={`admin-receipt-preview-toast admin-receipt-preview-toast--${statusToast.type}`}
            role="status"
            aria-live="polite"
          >
            {statusToast.type === 'success'
              ? <CheckCircle2 size={16} aria-hidden="true" />
              : <CircleAlert size={16} aria-hidden="true" />}
            <span>{statusToast.message}</span>
          </p>
        )}
      </div>

      <footer className="admin-receipt-preview-footer">
        <button
          type="button"
          className="admin-receipt-preview-cancel"
          onClick={onClose}
        >
          Tutup
        </button>
        <div className="admin-receipt-preview-cta">
          {supportsShare && (
            <button
              type="button"
              className="admin-receipt-preview-share"
              onClick={onShare}
              disabled={cancelled || exporting}
            >
              {exportingAction === 'share'
                ? <LoaderCircle size={16} className="admin-receipt-spinner" aria-hidden="true" />
                : <Share2 size={16} aria-hidden="true" />}
              {exportingAction === 'share' ? 'Menyiapkan…' : 'Bagikan'}
            </button>
          )}
          <button
            type="button"
            className="admin-receipt-preview-download"
            onClick={onDownload}
            disabled={cancelled || exporting}
          >
            {exportingAction === 'download'
              ? <LoaderCircle size={16} className="admin-receipt-spinner" aria-hidden="true" />
              : <Download size={16} aria-hidden="true" />}
            {exportingAction === 'download' ? 'Membuat PNG…' : 'Unduh PNG'}
          </button>
        </div>
      </footer>
    </dialog>
  )
}

// Daftar riwayat kwitansi (API atau sesi lokal mock) dengan pencarian cepat.
function ReceiptHistory({ receipts, error, apiMode, selectedId, onPreview, onEdit, onCancel }) {
  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    if (!searchInput) return undefined
    const timer = setTimeout(() => setDebouncedQuery(searchInput), 150)
    return () => clearTimeout(timer)
  }, [searchInput])

  const indexedReceipts = useMemo(
    () => buildReceiptSearchIndex(receipts || []),
    [receipts]
  )
  const visibleReceipts = useMemo(
    () => filterReceipts(indexedReceipts, debouncedQuery),
    [indexedReceipts, debouncedQuery]
  )
  const isSearching = Boolean(debouncedQuery.trim())

  return (
    <section className="admin-panel admin-receipt-history" aria-labelledby="admin-receipt-history-title">
      <div className="admin-receipt-history-heading">
        <div>
          <h2 id="admin-receipt-history-title">Riwayat Kwitansi</h2>
          <p>
            {apiMode
              ? 'Daftar kwitansi pemasukan dan pengeluaran yang telah diterbitkan. Klik ikon mata untuk melihat pratinjau atau mengunduh PNG.'
              : 'Mode simulasi lokal — kwitansi yang dibuat tersimpan sementara pada sesi ini. Klik ikon mata untuk melihat pratinjau.'}
          </p>
        </div>
        {receipts && receipts.length > 0 && (
          <div className="admin-receipt-history-search-wrap">
            <label className="admin-receipt-history-search">
              <Search size={15} aria-hidden="true" />
              <span className="sr-only">Cari riwayat kwitansi</span>
              <input
                type="search"
                maxLength={120}
                autoComplete="off"
                placeholder="Cari no, nama, keperluan, tanggal, nominal…"
                value={searchInput}
                onChange={(event) => {
                  const next = event.target.value
                  setSearchInput(next)
                  if (!next) setDebouncedQuery('')
                }}
              />
              {searchInput && (
                <button
                  type="button"
                  className="admin-receipt-history-search-clear"
                  aria-label="Bersihkan pencarian kwitansi"
                  onClick={() => { setSearchInput(''); setDebouncedQuery('') }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </label>
            {isSearching && (
              <span className="admin-receipt-history-count" role="status">
                {visibleReceipts.length} dari {receipts.length} kwitansi
              </span>
            )}
          </div>
        )}
      </div>
      {error ? (
        <p className="admin-receipt-history-state" role="alert">{error}</p>
      ) : !receipts ? (
        <p className="admin-receipt-history-state" role="status">Memuat riwayat kwitansi…</p>
      ) : !receipts.length ? (
        <p className="admin-receipt-history-state">
          Belum ada kwitansi yang diterbitkan. Klik <strong>Buat Kwitansi</strong> untuk membuat kwitansi baru.
        </p>
      ) : !visibleReceipts.length ? (
        <p className="admin-receipt-history-state" role="status">
          Tidak ada kwitansi yang cocok dengan pencarian &ldquo;{debouncedQuery.trim()}&rdquo;. Coba kata kunci lain seperti nomor, nama, keperluan, bulan, atau nominal.
        </p>
      ) : (
        <ul className="admin-receipt-history-list">
          {visibleReceipts.map((item) => {
            const isSelected = item.id === selectedId
            const isCancelled = item.status === 'Dibatalkan'
            const isExpense = item.type === 'pengeluaran'
            const rowClasses = [
              isSelected && 'is-selected',
              isCancelled && 'is-cancelled',
            ].filter(Boolean).join(' ') || undefined
            const detailText = [item.date, item.purpose, item.categoryLabel].filter(Boolean).join(' · ')
            const labelRef = item.number ? `kwitansi ${item.number}` : `draf kwitansi ${item.payer}`

            return (
              <li key={item.id} className={rowClasses}>
                <div className="admin-receipt-history-main">
                  <div className="admin-receipt-history-badges">
                    <strong className="admin-receipt-history-number">
                      {item.number ? `No. ${item.number}` : 'Draf Lokal'}
                    </strong>
                    <span className={`admin-receipt-history-type admin-receipt-history-type--${isExpense ? 'expense' : 'income'}`}>
                      {isExpense ? 'Pengeluaran' : 'Pemasukan'}
                    </span>
                    {item.transactionId && (
                      <span className="admin-receipt-history-origin">Otomatis</span>
                    )}
                    {isCancelled && <span className="admin-receipt-history-badge">Dibatalkan</span>}
                  </div>
                  <p className="admin-receipt-history-party">{item.payer}</p>
                  {detailText && <span className="admin-receipt-history-meta">{detailText}</span>}
                </div>
                <span className={`admin-receipt-history-amount${isExpense ? ' is-expense' : ''}`}>
                  {formatRupiah(Number(item.amount))}
                </span>
                <div className="admin-receipt-history-actions">
                  <button
                    type="button"
                    className={`admin-receipt-history-icon admin-receipt-history-show${isSelected ? ' is-active' : ''}`}
                    aria-label={`Tampilkan ${labelRef}`}
                    title="Lihat pratinjau kwitansi"
                    onClick={(event) => onPreview(item, event)}
                  >
                    <Eye size={16} aria-hidden="true" />
                  </button>
                  {apiMode && item.status === 'Aktif' && (
                    <>
                      <button
                        type="button"
                        className="admin-receipt-history-icon admin-receipt-history-icon--edit"
                        aria-label={`Ubah kwitansi ${item.number}`}
                        title="Ubah"
                        onClick={(event) => onEdit(item, event)}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="admin-receipt-history-icon admin-receipt-history-icon--delete"
                        aria-label={`Batalkan kwitansi ${item.number}`}
                        title="Batalkan"
                        onClick={(event) => onCancel(item, event)}
                      >
                        <Ban size={15} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

// Konfirmasi pembatalan kwitansi (baris tetap tersimpan; transaksi keuangan tidak pernah ikut dihapus).
function ReceiptCancelDialog({ receipt, onConfirm, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const hasTransaction = Boolean(receipt.transactionId)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector('.admin-crud-cancel')?.focus()
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [returnFocusRef])

  async function submit(event) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      await onConfirm()
    } catch (cause) {
      setError(cause.message)
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="admin-crud-dialog admin-crud-dialog--delete" aria-labelledby="admin-receipt-delete-title" onCancel={(event) => { event.preventDefault(); if (!submitting) onClose() }}>
      <header>
        <h2 id="admin-receipt-delete-title">Batalkan Kwitansi?</h2>
        <button type="button" disabled={submitting} aria-label="Tutup dialog batalkan kwitansi" onClick={onClose}>
          <X size={22} aria-hidden="true" />
        </button>
      </header>
      <form noValidate onSubmit={submit} aria-busy={submitting}>
        <div className="admin-crud-warning">
          <TriangleAlert size={22} aria-hidden="true" />
          <p>
            Batalkan kwitansi <strong>No. {receipt.number}</strong> untuk {receipt.payer} sebesar {formatRupiah(Number(receipt.amount))}? Kwitansi tetap tersimpan berstatus Dibatalkan, nomornya tidak dipakai ulang, dan pembatalan tidak dapat diurungkan.
          </p>
        </div>
        <p className="admin-receipt-delete-note">
          {hasTransaction
            ? 'Transaksi keuangan terkait tidak ikut terhapus dan saldo kas tidak berubah. Penghapusan transaksi hanya dilakukan melalui menu Laporan atau Detail Transaksi.'
            : 'Pembatalan hanya menandai kwitansi sebagai tidak berlaku dan tidak mengubah transaksi maupun saldo kas.'}
        </p>
        {error && <p className="admin-crud-error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="admin-crud-cancel" disabled={submitting} onClick={onClose}>Batal</button>
          <button type="submit" className="admin-crud-delete-confirm" disabled={submitting}>
            <Ban size={16} aria-hidden="true" />
            {submitting ? 'Membatalkan…' : 'Ya, Batalkan Kwitansi'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export default function AdminReceiptPage() {
  const apiMode = dataSource !== 'mock'
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedReceiptId = searchParams.get('receipt') || ''
  const [receipts, setReceipts] = useState(apiMode ? null : [])
  const [previewing, setPreviewing] = useState(null)
  const [historyError, setHistoryError] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [cancelling, setCancelling] = useState(null)
  const [historyMessage, setHistoryMessage] = useState('')
  const [exportingAction, setExportingAction] = useState('')
  const [previewToast, setPreviewToast] = useState(null)
  const trigger = useRef(null)
  const rowTrigger = useRef(null)
  const previewTrigger = useRef(null)
  const exportSheet = useRef(null)
  const exportController = useRef(null)
  const requestedReceiptIdRef = useRef(requestedReceiptId)
  const supportsShare = useMemo(() => canShareReceiptFile(), [])

  useEffect(() => () => exportController.current?.abort(), [])

  useEffect(() => {
    if (!apiMode) return undefined
    const controller = new AbortController()
    getAdminReceipts({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setReceipts(data)
        const targetId = requestedReceiptIdRef.current
        if (targetId) {
          requestedReceiptIdRef.current = ''
          const match = data.find((item) => item.id === targetId)
          if (match) {
            previewTrigger.current = trigger.current
            setPreviewing(match)
          } else {
            setSearchParams({}, { replace: true })
          }
        }
      })
      .catch((cause) => { if (!controller.signal.aborted) setHistoryError(cause.message) })
    return () => controller.abort()
  }, [apiMode, setSearchParams])

  useEffect(() => {
    if (!previewToast) return undefined
    const timer = setTimeout(() => setPreviewToast(null), 3500)
    return () => clearTimeout(timer)
  }, [previewToast])

  function openPreview(item, event) {
    previewTrigger.current = event?.currentTarget || trigger.current
    setPreviewToast(null)
    setPreviewing(item)
    if (apiMode && item?.id) {
      setSearchParams({ receipt: item.id }, { replace: true })
    }
  }

  function closePreview() {
    exportController.current?.abort()
    exportController.current = null
    setExportingAction('')
    setPreviewToast(null)
    setPreviewing(null)
    if (searchParams.has('receipt')) {
      setSearchParams({}, { replace: true })
    }
  }

  async function handleSave(values) {
    if (!apiMode) {
      const localId = typeof crypto?.randomUUID === 'function' ? `mock-${crypto.randomUUID()}` : `mock-${Date.now()}`
      const localReceipt = {
        ...values,
        id: localId,
        number: '',
        status: 'Aktif',
        cancelledAt: null,
        transactionId: null,
        categoryId: null,
        categoryLabel: '',
      }
      setReceipts((previous) => [localReceipt, ...(previous || [])])
      setModalOpen(false)
      setHistoryMessage('Draf kwitansi lokal dibuat (belum tersimpan ke server).')
      previewTrigger.current = trigger.current
      setPreviewToast(null)
      setPreviewing(localReceipt)
      return
    }
    const created = await createAdminReceipt(values)
    setReceipts((previous) => [created, ...(previous || [])])
    setModalOpen(false)
    setHistoryMessage(`Kwitansi No. ${created.number} berhasil diterbitkan sebagai dokumen mandiri (saldo kas tidak berubah).`)
    previewTrigger.current = trigger.current
    setPreviewToast(null)
    setPreviewing(created)
    setSearchParams({ receipt: created.id }, { replace: true })
  }

  async function handleEditSave(values) {
    const updated = await updateAdminReceipt(editing.id, values)
    setReceipts((previous) => (previous || []).map((item) => (item.id === updated.id ? updated : item)))
    if (previewing?.id === updated.id) setPreviewing(updated)
    setEditing(null)
    setHistoryMessage(`Kwitansi No. ${updated.number} berhasil diperbarui tanpa mengubah saldo kas.`)
  }

  async function handleCancel() {
    const result = await cancelAdminReceipt(cancelling.id)
    setReceipts((previous) => (previous || []).map((item) => (item.id === result.receipt.id ? result.receipt : item)))
    if (previewing?.id === result.receipt.id) setPreviewing(result.receipt)
    setCancelling(null)
    const linkedNote = result.receipt.transactionId ? ' Transaksi keuangan terkait tetap tercatat.' : ''
    setHistoryMessage(`Kwitansi No. ${result.receipt.number} dibatalkan.${linkedNote}`)
  }

  function openRowDialog(setter, item, event) {
    rowTrigger.current = event.currentTarget
    setHistoryMessage('')
    setter(item)
  }

  async function handleExport(mode = 'download') {
    if (!previewing || previewing.status === 'Dibatalkan' || exportController.current) return
    const controller = new AbortController()
    exportController.current = controller
    setExportingAction(mode)
    setPreviewToast(null)
    try {
      const sheet = exportSheet.current?.firstElementChild
      const file = await createReceiptPng({
        sheet,
        date: previewing.date,
        number: previewing.number,
        signal: controller.signal,
      })
      controller.signal.throwIfAborted()
      if (mode === 'share') {
        const shareResult = await shareReceiptPngFile({
          blob: file.blob,
          filename: file.filename,
          receipt: previewing,
        })
        if (shareResult.status === 'shared') {
          setPreviewToast({ type: 'success', message: 'Kwitansi siap dibagikan.' })
        } else if (shareResult.status === 'fallback') {
          downloadReportFile(file)
          setPreviewToast({ type: 'success', message: 'Berbagi langsung tidak didukung; kwitansi berhasil diunduh sebagai PNG.' })
        }
        return
      }
      downloadReportFile(file)
      setPreviewToast({ type: 'success', message: 'Kwitansi berhasil diunduh.' })
    } catch (cause) {
      if (!controller.signal.aborted) {
        setPreviewToast({ type: 'error', message: `Kwitansi gagal diproses. ${cause.message}` })
      }
    } finally {
      exportController.current = null
      if (!controller.signal.aborted) setExportingAction('')
    }
  }

  return (
    <div className="admin-receipt">
      <header className="admin-receipt-heading">
        <div>
          <h2>Kwitansi</h2>
          <p>Buat, kelola, dan unduh kwitansi infaq &amp; pengeluaran (PNG)</p>
        </div>
        <button
          ref={trigger}
          type="button"
          className="admin-receipt-create"
          disabled={Boolean(exportingAction)}
          onClick={() => { setHistoryMessage(''); setModalOpen(true) }}
        >
          <Plus size={16} aria-hidden="true" />
          Buat Kwitansi
        </button>
      </header>

      {historyMessage && <p className="admin-crud-feedback" role="status">{historyMessage}</p>}

      <ReceiptHistory
        receipts={receipts}
        error={historyError}
        apiMode={apiMode}
        selectedId={previewing?.id}
        onPreview={openPreview}
        onEdit={(item, event) => openRowDialog(setEditing, item, event)}
        onCancel={(item, event) => openRowDialog(setCancelling, item, event)}
      />

      {exportingAction && <p className="sr-only" role="status">Sedang membuat berkas PNG kwitansi.</p>}

      {previewing && (
        <>
          <div ref={exportSheet} className="admin-receipt-export" aria-hidden="true">
            <ReceiptDocument receipt={previewing} />
          </div>
          <ReceiptPreviewDialog
            receipt={previewing}
            supportsShare={supportsShare}
            exportingAction={exportingAction}
            statusToast={previewToast}
            onDownload={() => handleExport('download')}
            onShare={() => handleExport('share')}
            onClose={closePreview}
            returnFocusRef={previewTrigger}
            fallbackFocusRef={trigger}
          />
        </>
      )}

      {modalOpen && (
        <AdminReceiptForm
          receipt={null}
          apiMode={apiMode}
          returnFocusRef={trigger}
          onClose={() => setModalOpen(false)}
          onSave={handleSave}
        />
      )}

      {editing && (
        <AdminReceiptForm
          mode="edit"
          receipt={editing}
          apiMode
          returnFocusRef={rowTrigger}
          onClose={() => setEditing(null)}
          onSave={handleEditSave}
        />
      )}

      {cancelling && (
        <ReceiptCancelDialog
          receipt={cancelling}
          returnFocusRef={rowTrigger}
          onClose={() => setCancelling(null)}
          onConfirm={handleCancel}
        />
      )}
    </div>
  )
}
