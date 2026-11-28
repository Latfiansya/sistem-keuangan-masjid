import { useEffect, useRef, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router'
import { Ban, CheckCircle2, CircleAlert, Download, Eye, LoaderCircle, Pencil, Receipt, Sparkles, TriangleAlert, X } from 'lucide-react'
import AdminReceiptForm from '../components/AdminReceiptForm.jsx'
import { resolveUploadedImage } from '../services/adminFileService.js'
import { getAdminProfile } from '../services/adminProfileService.js'
import { createReceiptPng } from '../services/adminReceiptExportService.js'
import { cancelAdminReceipt, createAdminReceipt, getAdminReceipts, updateAdminReceipt } from '../services/adminReceiptService.js'
import { downloadReportFile } from '../services/reportExportService.js'
import { receiptAmountInWords } from '../utils/adminReceipt.js'
import { dataSource } from '../utils/env.js'
import { formatRupiah } from '../utils/reportFormatters.js'
import '../components/AdminModalDialog.css'
import './AdminReceiptPage.css'

const DEFAULT_LOGO_SRC = `${import.meta.env.BASE_URL}assets/masjid-logo.webp`

function ReceiptDocument({ receipt, logoSrc = DEFAULT_LOGO_SRC, onLogoError }) {
  const issued = Boolean(receipt?.number)
  const isExpense = receipt?.type === 'pengeluaran'
  const fields = [
    ['No', receipt?.number || 'Belum diterbitkan'],
    [isExpense ? 'Telah diserahkan kepada' : 'Telah terima dari', receipt?.payer || (isExpense ? 'Nama penerima dana' : 'Nama pemberi infaq')],
    ['Uang sejumlah', receipt ? formatRupiah(Number(receipt.amount)) : 'Nominal jumlah'],
    [isExpense ? 'Untuk Keperluan' : 'Untuk Pembayaran', receipt?.purpose || (isExpense ? 'Keterangan pengeluaran' : 'Keterangan infaq')],
    ['Metode Pembayaran', receipt?.method || 'Pilih metode pembayaran'],
  ]

  return (
    <article className="admin-receipt-document" aria-label={issued ? `Kwitansi ${receipt.number}` : 'Pratinjau draft kwitansi'}>
      <header className="admin-receipt-banner">
        <div>
          <img
            className="admin-receipt-logo"
            src={logoSrc}
            alt="Logo Masjid Al-Hidayah"
            onError={onLogoError}
          />
          <span className="admin-receipt-banner-divider" aria-hidden="true" />
          <h3>KWITANSI</h3>
        </div>
      </header>
      <div className="admin-receipt-body">
        <div className="admin-receipt-meta-row">
          <span className={`admin-receipt-kind-pill admin-receipt-kind-pill--${isExpense ? 'expense' : 'income'}`}>
            {isExpense ? 'Kwitansi Pengeluaran' : 'Kwitansi Pemasukan'}
          </span>
          {!issued && <p className="admin-receipt-draft">Pratinjau Draf · Belum Diterbitkan</p>}
          {receipt?.status === 'Dibatalkan' && <p className="admin-receipt-cancelled">Dibatalkan — kwitansi ini tidak berlaku</p>}
        </div>
        <dl>
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="admin-receipt-bottom">
          <p><span>Terbilang:</span> <strong>{receipt ? receiptAmountInWords(Number(receipt.amount)) : 'Belum diisi'}</strong></p>
          <p><strong>Yogyakarta,</strong> {receipt?.date || 'dd/mm/yyyy'}</p>
        </div>
        <p className="admin-receipt-generated">
          <Sparkles size={16} aria-hidden="true" />
          Diterbitkan secara digital oleh Masjid Al-Hidayah
        </p>
      </div>
    </article>
  )
}

// Riwayat kwitansi tersimpan (mode API), termasuk yang dibatalkan; memilih baris menampilkan kwitansi di pratinjau.
function ReceiptHistory({ receipts, error, selectedId, onSelect, onEdit, onCancel }) {
  return (
    <section className="admin-panel admin-receipt-history" aria-labelledby="admin-receipt-history-title">
      <div className="admin-receipt-history-heading">
        <h2 id="admin-receipt-history-title">Riwayat Kwitansi</h2>
        <p>Daftar kwitansi pemasukan dan pengeluaran yang telah diterbitkan. Klik Tampilkan untuk melihat atau mengunduh PNG.</p>
      </div>
      {error ? (
        <p className="admin-receipt-history-state" role="alert">{error}</p>
      ) : !receipts ? (
        <p className="admin-receipt-history-state" role="status">Memuat riwayat kwitansi…</p>
      ) : !receipts.length ? (
        <p className="admin-receipt-history-state">Belum ada kwitansi yang diterbitkan.</p>
      ) : (
        <ul className="admin-receipt-history-list">
          {receipts.map((item) => {
            const isSelected = item.id === selectedId
            const isCancelled = item.status === 'Dibatalkan'
            const isExpense = item.type === 'pengeluaran'
            const rowClasses = [
              isSelected && 'is-selected',
              isCancelled && 'is-cancelled',
            ].filter(Boolean).join(' ') || undefined
            const detailText = [item.date, item.purpose, item.categoryLabel].filter(Boolean).join(' · ')

            return (
              <li key={item.id} className={rowClasses}>
                <div className="admin-receipt-history-main">
                  <div className="admin-receipt-history-badges">
                    <strong className="admin-receipt-history-number">No. {item.number}</strong>
                    <span className={`admin-receipt-history-type admin-receipt-history-type--${isExpense ? 'expense' : 'income'}`}>
                      {isExpense ? 'Pengeluaran' : 'Pemasukan'}
                    </span>
                    <span className="admin-receipt-history-origin">
                      {item.transactionId ? 'Terhubung transaksi' : 'Mandiri'}
                    </span>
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
                    className={`admin-receipt-history-show${isSelected ? ' is-active' : ''}`}
                    aria-label={isSelected ? `Batal tampilkan kwitansi ${item.number}` : `Tampilkan kwitansi ${item.number}`}
                    aria-pressed={isSelected}
                    title={isSelected ? 'Klik lagi untuk kembali ke draf kosong' : 'Tampilkan pada pratinjau'}
                    onClick={() => onSelect(item)}
                  >
                    <Eye size={15} aria-hidden="true" />
                    <span>{isSelected ? 'Ditampilkan' : 'Tampilkan'}</span>
                  </button>
                  {item.status === 'Aktif' ? (
                    <div className="admin-receipt-history-icon-group">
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
                    </div>
                  ) : (
                    <span className="admin-receipt-history-icon-spacer" aria-hidden="true" />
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

// Konfirmasi pembatalan kwitansi (baris tetap tersimpan); opsi hapus transaksi hanya muncul jika terhubung transaksi.
function ReceiptCancelDialog({ receipt, onConfirm, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const hasTransaction = Boolean(receipt.transactionId)
  const [withTransaction, setWithTransaction] = useState(false)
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
      await onConfirm({ withTransaction: hasTransaction && withTransaction })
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
        {hasTransaction ? (
          <>
            <label className="admin-crud-checkbox" htmlFor="admin-receipt-delete-transaction">
              <input
                id="admin-receipt-delete-transaction"
                type="checkbox"
                checked={withTransaction}
                disabled={submitting}
                onChange={(event) => setWithTransaction(event.target.checked)}
              />
              Hapus juga transaksi pemasukannya ({receipt.categoryLabel || 'Kas terkait'})
            </label>
            <p className="admin-receipt-delete-note">
              {withTransaction
                ? 'Pemasukan ikut dihapus dari laporan dan saldo kategori berkurang. Ditolak bila saldo kategori sudah terpakai.'
                : 'Pemasukan tetap tercatat di laporan; hanya kwitansinya yang dibatalkan.'}
            </p>
          </>
        ) : (
          <p className="admin-receipt-delete-note">
            Kwitansi ini bersifat mandiri sehingga pembatalan tidak mengubah transaksi maupun saldo kas.
          </p>
        )}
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
  const { reloadWorkspace } = useOutletContext() || {}
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedReceiptId = searchParams.get('receipt') || ''
  const [receipt, setReceipt] = useState(null)
  const [receipts, setReceipts] = useState(apiMode ? null : [])
  const [logoSrc, setLogoSrc] = useState(DEFAULT_LOGO_SRC)
  const [historyError, setHistoryError] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [cancelling, setCancelling] = useState(null)
  const [historyMessage, setHistoryMessage] = useState('')
  const [previewNotice, setPreviewNotice] = useState('')
  const [exporting, setExporting] = useState(false)
  const [toast, setToast] = useState(null)
  const [saved, setSaved] = useState(false)
  const trigger = useRef(null)
  const rowTrigger = useRef(null)
  const previewRef = useRef(null)
  const exportSheet = useRef(null)
  const downloadButton = useRef(null)
  const exportController = useRef(null)

  const requestedReceiptIdRef = useRef(requestedReceiptId)

  useEffect(() => () => exportController.current?.abort(), [])

  useEffect(() => {
    if (!apiMode) return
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
            setReceipt(match)
            setSaved(false)
            setPreviewNotice(`Kwitansi No. ${match.number} sedang ditampilkan pada pratinjau di bagian atas.`)
            requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
          } else {
            setSearchParams({}, { replace: true })
          }
        }
      })
      .catch((cause) => { if (!controller.signal.aborted) setHistoryError(cause.message) })
    getAdminProfile({ signal: controller.signal })
      .then((profile) => {
        if (controller.signal.aborted || !profile) return
        const uploadedLogo = resolveUploadedImage(profile.logoPath)
        if (uploadedLogo) setLogoSrc(uploadedLogo)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [apiMode, setSearchParams])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  function handleLogoError() {
    if (logoSrc !== DEFAULT_LOGO_SRC) setLogoSrc(DEFAULT_LOGO_SRC)
  }

  function handleSelectReceipt(item) {
    if (receipt?.id === item.id) {
      setReceipt(null)
      setSaved(false)
      setToast(null)
      setHistoryMessage('')
      setPreviewNotice('')
      if (searchParams.has('receipt')) {
        setSearchParams({}, { replace: true })
      }
      return
    }
    setReceipt(item)
    setSaved(false)
    setToast(null)
    setHistoryMessage('')
    setPreviewNotice(`Kwitansi No. ${item.number} sedang ditampilkan pada pratinjau di bagian atas.`)
    setSearchParams({ receipt: item.id }, { replace: true })
    previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function handleSave(values) {
    if (!apiMode) {
      setReceipt(values)
      setSaved(true)
      setPreviewNotice('')
      setModalOpen(false)
      return
    }
    const created = await createAdminReceipt(values)
    setReceipt(created)
    setReceipts((previous) => [created, ...(previous || [])])
    setSaved(true)
    setPreviewNotice('')
    setModalOpen(false)
    setHistoryMessage('')
  }

  async function handleEditSave(values) {
    const updated = await updateAdminReceipt(editing.id, values)
    setReceipts((previous) => (previous || []).map((item) => (item.id === updated.id ? updated : item)))
    if (receipt?.id === updated.id) setReceipt(updated)
    setEditing(null)
    setSaved(false)
    setHistoryMessage(`Kwitansi No. ${updated.number} berhasil diperbarui tanpa mengubah saldo kas.`)
  }

  async function handleCancel({ withTransaction }) {
    const result = await cancelAdminReceipt(cancelling.id, { withTransaction })
    setReceipts((previous) => (previous || []).map((item) => (item.id === result.receipt.id ? result.receipt : item)))
    if (receipt?.id === result.receipt.id) setReceipt(result.receipt)
    setCancelling(null)
    setSaved(false)
    const deletedNote = result.deletedTransactionId
      ? ' dan transaksi terkait dihapus'
      : result.receipt.transactionId
        ? '; transaksi terkait tetap tercatat'
        : ''
    setHistoryMessage(`Kwitansi No. ${result.receipt.number} dibatalkan${deletedNote}.`)
    if (result.deletedTransactionId) {
      await reloadWorkspace?.()
    }
  }

  function openRowDialog(setter, item, event) {
    rowTrigger.current = event.currentTarget
    setToast(null)
    setHistoryMessage('')
    setter(item)
  }

  async function handleDownload() {
    if (!receipt || exportController.current) return
    const controller = new AbortController()
    exportController.current = controller
    setExporting(true)
    setToast(null)
    if (window.innerWidth < 480) downloadButton.current?.scrollIntoView({ block: 'center' })
    try {
      const file = await createReceiptPng({ sheet: exportSheet.current.firstElementChild, date: receipt.date, number: receipt.number, signal: controller.signal })
      controller.signal.throwIfAborted()
      downloadReportFile(file)
      setToast({ type: 'success', message: 'Kwitansi berhasil diunduh' })
    } catch (cause) {
      if (!controller.signal.aborted) setToast({ type: 'error', message: `Kwitansi gagal diunduh. ${cause.message}` })
    } finally {
      exportController.current = null
      if (!controller.signal.aborted) setExporting(false)
    }
  }

  const cancelled = receipt?.status === 'Dibatalkan'
  const note = !receipt
    ? 'Isi field melalui Buat Kwitansi atau pilih dari Riwayat Kwitansi sebelum mengunduh PNG.'
    : cancelled ? `Kwitansi ${receipt.number} sudah dibatalkan sehingga tidak dapat diunduh.`
    : receipt.number ? `Kwitansi No. ${receipt.number} tersimpan di database.` : 'PNG menyertakan penanda draft. Nomor resmi dan penyimpanan server hanya tersedia pada mode API.'

  return (
    <div className="admin-receipt">
      <header className="admin-receipt-heading">
        <div>
          <h2>Kwitansi</h2>
          <p>Buat, kelola, dan unduh kwitansi infaq &amp; pengeluaran (PNG)</p>
        </div>
        <button ref={trigger} type="button" className="admin-receipt-create" disabled={exporting} onClick={() => { setToast(null); setModalOpen(true) }}>
          <Receipt size={20} aria-hidden="true" />
          Buat Kwitansi
        </button>
      </header>
      <div ref={previewRef} className="admin-receipt-preview-anchor">
        {previewNotice && (
          <p className="admin-receipt-preview-notice" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>{previewNotice}</span>
          </p>
        )}
        <ReceiptDocument receipt={receipt} logoSrc={logoSrc} onLogoError={handleLogoError} />
      </div>
      <button
        ref={downloadButton}
        type="button"
        className="admin-receipt-download"
        onClick={handleDownload}
        disabled={!receipt || cancelled || exporting}
        aria-describedby="admin-receipt-download-note"
      >
        {exporting ? <LoaderCircle size={20} className="admin-receipt-spinner" aria-hidden="true" /> : <Download size={20} aria-hidden="true" />}
        {exporting ? 'Membuat PNG…' : 'Unduh PNG'}
      </button>
      <p id="admin-receipt-download-note" className="admin-receipt-note">{note}</p>
      {saved && (
        <p className="admin-receipt-note" role="status">
          {receipt?.number
            ? `Kwitansi No. ${receipt.number} berhasil diterbitkan sebagai dokumen mandiri (saldo kas tidak berubah).`
            : 'Pratinjau lokal diperbarui. Draft belum tersimpan ke server.'}
        </p>
      )}
      {historyMessage && <p className="admin-crud-feedback" role="status">{historyMessage}</p>}
      {apiMode && (
        <ReceiptHistory
          receipts={receipts}
          error={historyError}
          selectedId={receipt?.id}
          onSelect={handleSelectReceipt}
          onEdit={(item, event) => openRowDialog(setEditing, item, event)}
          onCancel={(item, event) => openRowDialog(setCancelling, item, event)}
        />
      )}
      {exporting && <p className="sr-only" role="status">Sedang membuat berkas PNG kwitansi.</p>}
      <div ref={exportSheet} className="admin-receipt-export" aria-hidden="true">
        <ReceiptDocument receipt={receipt} logoSrc={logoSrc} onLogoError={handleLogoError} />
      </div>
      {toast && (
        <div className={`admin-receipt-toast admin-receipt-toast--${toast.type}`} role="status" aria-live="polite">
          {toast.type === 'success' ? <Download size={22} aria-hidden="true" /> : <CircleAlert size={22} aria-hidden="true" />}
          <span>{toast.message}</span>
        </div>
      )}
      {modalOpen && (
        <AdminReceiptForm
          receipt={receipt}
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
