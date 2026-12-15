import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useOutletContext } from 'react-router'
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  LoaderCircle,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Share2,
  X,
  XCircle,
} from 'lucide-react'
import AdminRupiahInput from '../components/AdminRupiahInput.jsx'
import CustomSelect from '../components/CustomSelect.jsx'
import { resolveUploadedImage } from '../services/adminFileService.js'
import { getAdminProfile } from '../services/adminProfileService.js'
import {
  canShareReceiptFile,
  DEFAULT_RECEIPT_LOGO_SRC,
  shareReceiptPngFile,
} from '../services/adminReceiptExportService.js'
import { exportReceiptDocumentToPng } from '../services/exportReceiptDocument.js'
import { getAdminReceipts, toReceiptView } from '../services/adminReceiptService.js'
import {
  INFAQ_PAYMENT_METHODS,
  INFAQ_STATUS_META,
  listAdminInfaqConfirmations,
  markAdminInfaqUnverified,
  verifyAdminInfaqConfirmation,
} from '../services/infaqConfirmationService.js'
import { downloadReportFile } from '../services/reportExportService.js'
import { buildFallbackReceiptFromInfaqItem } from '../utils/adminReceipt.js'
import { dataSource } from '../utils/env.js'
import { formatReportDate, formatReportShortDate, formatRupiah } from '../utils/reportFormatters.js'
import { useFloatingPopover } from '../utils/useFloatingPopover.js'
import './AdminInfaqConfirmationPage.css'
import '../components/AdminModalDialog.css'

const STATUS_TABS = [
  { id: 'all', label: 'Semua' },
  { id: 'menunggu', label: 'Menunggu' },
  { id: 'terverifikasi', label: 'Terverifikasi' },
  { id: 'belum_terverifikasi', label: 'Belum Terverifikasi' },
]

function formatWibTimestamp(isoDateTime) {
  if (!isoDateTime) return '—'
  const [datePart, timePart] = String(isoDateTime).split('T')
  const dateText = formatReportDate(datePart)
  const shortTime = timePart ? timePart.slice(0, 5) : ''
  return shortTime ? `${dateText}, ${shortTime} WIB` : dateText
}

function formatShortWibTimestamp(isoDateTime) {
  if (!isoDateTime) return '—'
  const [datePart, timePart] = String(isoDateTime).split('T')
  const dateText = formatReportShortDate(datePart)
  const shortTime = timePart ? timePart.slice(0, 5) : ''
  return shortTime ? `${dateText}, ${shortTime}` : dateText
}

function renderStatusIcon(tone) {
  if (tone === 'verified') return <CheckCircle2 size={16} aria-hidden="true" />
  if (tone === 'unverified') return <XCircle size={16} aria-hidden="true" />
  return <Clock size={16} aria-hidden="true" />
}

// Menu popover sekunder [⋯] pada banner notifikasi pasca-verifikasi; tidak dirender bila 0 aksi sekunder.
export function BannerOverflowMenu({ actionResult, supportsShare, exportingKey, copiedBanner, onShare, onCopy }) {
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const isVerified = actionResult?.kind === 'verified'
  const hasShare = Boolean(isVerified && supportsShare && (actionResult.receipt || actionResult.receiptId))
  const hasCopy = Boolean(actionResult?.whatsappMessage)
  const hasReceiptLink = Boolean(isVerified && actionResult.receiptId)
  const hasSecondaryActions = hasShare || hasCopy || hasReceiptLink

  const { triggerRef, popoverRef, style, portalTarget } = useFloatingPopover({
    open: open && hasSecondaryActions,
    onClose: close,
    estimatedHeight: 148,
    minWidth: 204,
    matchTriggerWidth: false,
  })

  if (!hasSecondaryActions) return null

  const isSharing = exportingKey === 'banner:share'

  const popover = open && portalTarget ? createPortal(
    <div
      ref={popoverRef}
      id={menuId}
      role="menu"
      aria-label={`Aksi lainnya untuk ${actionResult.kodeReferensi}`}
      className="custom-popover admin-infaq-overflow-menu"
      style={style || { visibility: 'hidden' }}
    >
      {hasShare && (
        <button
          type="button"
          role="menuitem"
          className="admin-infaq-overflow-item"
          disabled={Boolean(exportingKey)}
          onClick={() => {
            close()
            onShare?.()
          }}
        >
          {isSharing
            ? <LoaderCircle size={15} className="admin-infaq-spinner" aria-hidden="true" />
            : <Share2 size={15} aria-hidden="true" />}
          <span>{isSharing ? 'Menyiapkan…' : 'Bagikan Kwitansi'}</span>
        </button>
      )}
      {hasCopy && (
        <button
          type="button"
          role="menuitem"
          className="admin-infaq-overflow-item"
          onClick={() => {
            onCopy?.()
            close()
          }}
        >
          {copiedBanner ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          <span>{copiedBanner ? 'Pesan Tersalin' : 'Salin Pesan WA'}</span>
        </button>
      )}
      {hasReceiptLink && (
        <Link
          role="menuitem"
          className="admin-infaq-overflow-item"
          to={`/admin/kwitansi?receipt=${encodeURIComponent(actionResult.receiptId)}`}
          onClick={close}
        >
          <Receipt size={15} aria-hidden="true" />
          <span>Buka di Menu Kwitansi</span>
        </Link>
      )}
    </div>,
    portalTarget
  ) : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="admin-infaq-btn admin-infaq-banner-overflow-trigger"
        aria-label={`Aksi lainnya untuk ${actionResult.kodeReferensi}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreHorizontal size={17} aria-hidden="true" />
      </button>
      {popover}
    </>
  )
}

// Banner notifikasi pasca-aksi (padat: 1 baris judul, 1 kalimat ringkas, 1 baris tombol kompak).
export function InfaqActionResultBanner({
  actionResult,
  supportsShare,
  exportingKey,
  copiedBanner,
  onDownload,
  onShare,
  onCopy,
  onClose,
  bannerRef,
}) {
  if (!actionResult) return null
  const isVerified = actionResult.kind === 'verified'
  return (
    <aside
      ref={bannerRef}
      className={`admin-infaq-result admin-infaq-result--${actionResult.kind}`}
      role="status"
      aria-live="polite"
    >
      <div className="admin-infaq-result-head">
        <div className="admin-infaq-result-copy">
          <strong>
            {isVerified
              ? `Terverifikasi · ${formatRupiah(actionResult.amount)}`
              : 'Belum Terverifikasi'}
          </strong>
          <p>
            {isVerified
              ? `${actionResult.donorName} (${actionResult.kodeReferensi}) dicatat ke kas · Kwitansi #${actionResult.receiptNumber || '—'}.`
              : `${actionResult.donorName} (${actionResult.kodeReferensi}) — saldo tetap; kirim WA untuk bukti.`}
          </p>
        </div>
        <button
          type="button"
          className="admin-infaq-dialog-close admin-infaq-result-close"
          aria-label="Tutup panel hasil aksi"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="admin-infaq-result-actions">
        {isVerified && (actionResult.receipt || actionResult.receiptId) && (
          <button
            type="button"
            className="admin-infaq-btn admin-infaq-btn--primary"
            disabled={Boolean(exportingKey)}
            onClick={onDownload}
          >
            {exportingKey === 'banner:download'
              ? <LoaderCircle size={15} className="admin-infaq-spinner" aria-hidden="true" />
              : <Download size={15} aria-hidden="true" />}
            <span>{exportingKey === 'banner:download' ? 'Membuat…' : 'Unduh PNG'}</span>
          </button>
        )}
        {actionResult.whatsappUrl && (
          <a
            className="admin-infaq-btn"
            href={actionResult.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={15} aria-hidden="true" />
            <span>Kirim WA</span>
          </a>
        )}
        {isVerified ? (
          <BannerOverflowMenu
            actionResult={actionResult}
            supportsShare={supportsShare}
            exportingKey={exportingKey}
            copiedBanner={copiedBanner}
            onShare={onShare}
            onCopy={onCopy}
          />
        ) : actionResult.whatsappMessage && (
          <button type="button" className="admin-infaq-btn" onClick={onCopy}>
            {copiedBanner ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{copiedBanner ? 'Tersalin' : 'Salin Pesan'}</span>
          </button>
        )}
      </div>
    </aside>
  )
}

// Baris ringkas klik-untuk-detail pada daftar utama Konfirmasi Infaq.
export function InfaqListRow({ item, onSelect }) {
  const statusMeta = INFAQ_STATUS_META[item.status] || { label: item.status, tone: 'waiting' }
  const isVerified = item.status === 'terverifikasi'
  const displayAmount = isVerified && item.verifiedAmount ? item.verifiedAmount : item.claimedAmount
  return (
    <li className="admin-infaq-item" data-infaq-code={item.kodeReferensi}>
      <button
        type="button"
        className="admin-infaq-row"
        onClick={(event) => onSelect(item, event.currentTarget)}
        aria-label={`Lihat detail infaq ${item.donorName}, ${formatRupiah(displayAmount)}, status ${statusMeta.label}`}
      >
        <span
          className={`admin-infaq-status-icon admin-infaq-status-icon--${statusMeta.tone}`}
          role="img"
          aria-label={statusMeta.label}
          title={statusMeta.label}
        >
          {renderStatusIcon(statusMeta.tone)}
        </span>
        <span className="admin-infaq-row-main">
          <strong className="admin-infaq-row-name">{item.donorName}</strong>
          <span className="admin-infaq-row-meta">
            <time dateTime={item.createdAt}>{formatShortWibTimestamp(item.createdAt)}</time>
            {' · '}
            {item.paymentMethod}
          </span>
        </span>
        <span className="admin-infaq-row-side">
          <strong className="admin-infaq-row-amount">{formatRupiah(displayAmount)}</strong>
          <ChevronRight size={17} className="admin-infaq-row-chevron" aria-hidden="true" />
        </span>
      </button>
    </li>
  )
}

// Modal Detail Konfirmasi Infaq (pola Master-Detail kompak standar 1C).
export function InfaqDetailDialog({
  item,
  supportsShare = false,
  exportingKey = '',
  onVerify,
  onUnverify,
  onDownload,
  onShare,
  onClose,
  returnFocusRef,
}) {
  const dialogRef = useRef(null)
  const transitioningRef = useRef(false)
  const statusMeta = INFAQ_STATUS_META[item.status] || { label: item.status, tone: 'waiting' }
  const isVerified = item.status === 'terverifikasi'
  const displayAmount = isVerified && item.verifiedAmount ? item.verifiedAmount : item.claimedAmount
  const downloadKey = `item:${item.id}:download`
  const shareKey = `item:${item.id}:share`

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const trigger = returnFocusRef?.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      document.body.style.overflow = overflow
      if (!transitioningRef.current && trigger?.isConnected) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [returnFocusRef])

  function handleActionTransition(callback) {
    transitioningRef.current = true
    callback(item)
  }

  return (
    <dialog
      ref={dialogRef}
      className="admin-infaq-dialog admin-infaq-dialog--detail"
      aria-labelledby="admin-infaq-detail-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="admin-infaq-dialog-header">
        <div>
          <h3 id="admin-infaq-detail-title">Detail Konfirmasi Infaq</h3>
          <p className="admin-infaq-detail-code">{item.kodeReferensi}</p>
        </div>
        <button type="button" className="admin-infaq-dialog-close" onClick={onClose} aria-label="Tutup detail konfirmasi">
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="admin-infaq-dialog-body">
        <div className="admin-infaq-detail-hero">
          <span className={`admin-infaq-status admin-infaq-status--${statusMeta.tone}`}>
            {statusMeta.label}
          </span>
          <div className="admin-infaq-detail-amount">
            <small>{isVerified ? 'Nominal Terverifikasi' : 'Nominal Klaim'}</small>
            <strong>{formatRupiah(displayAmount)}</strong>
            {isVerified && item.verifiedAmount !== null && item.verifiedAmount !== item.claimedAmount && (
              <span>Klaim awal: {formatRupiah(item.claimedAmount)}</span>
            )}
          </div>
        </div>

        <dl className="admin-infaq-dialog-summary">
          <div>
            <dt>Kode Referensi</dt>
            <dd className="admin-infaq-detail-mono">{item.kodeReferensi}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{statusMeta.label}</dd>
          </div>
          <div>
            <dt>Pemberi Infaq</dt>
            <dd>{item.donorName}{item.isAnonymous ? ' (Anonim)' : ''}</dd>
          </div>
          <div>
            <dt>Nomor WhatsApp</dt>
            <dd>{item.whatsappNumber}</dd>
          </div>
          <div>
            <dt>Tanggal &amp; Jam</dt>
            <dd><time dateTime={item.createdAt}>{formatWibTimestamp(item.createdAt)}</time></dd>
          </div>
          <div>
            <dt>Metode</dt>
            <dd>{item.paymentMethod}</dd>
          </div>
          {isVerified && (
            <>
              <div>
                <dt>Kategori Dana</dt>
                <dd>{item.categoryLabel || '—'}</dd>
              </div>
              <div>
                <dt>No. Kwitansi</dt>
                <dd>{item.receiptNumber || '—'}</dd>
              </div>
              {item.verifiedByName && (
                <div>
                  <dt>Diverifikasi Oleh</dt>
                  <dd>{item.verifiedByName}</dd>
                </div>
              )}
              {item.verifiedAt && (
                <div>
                  <dt>Waktu Verifikasi</dt>
                  <dd><time dateTime={item.verifiedAt}>{formatWibTimestamp(item.verifiedAt)}</time></dd>
                </div>
              )}
            </>
          )}
          {item.note && (
            <div className="admin-infaq-dialog-summary-full">
              <dt>Catatan Pemberi Infaq</dt>
              <dd>{item.note}</dd>
            </div>
          )}
          {item.adminNote && (
            <div className="admin-infaq-dialog-summary-full">
              <dt>Catatan Admin</dt>
              <dd className="admin-infaq-note--admin">{item.adminNote}</dd>
            </div>
          )}
        </dl>

        <div className="admin-infaq-detail-actions">
          {!isVerified ? (
            <>
              <button
                type="button"
                className="admin-infaq-btn admin-infaq-btn--primary"
                onClick={() => handleActionTransition(onVerify)}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Verifikasi &amp; Catat</span>
              </button>
              <button
                type="button"
                className="admin-infaq-btn admin-infaq-btn--warn"
                onClick={() => handleActionTransition(onUnverify)}
              >
                <XCircle size={15} aria-hidden="true" />
                <span>Belum Terverifikasi</span>
              </button>
              {item.status === 'belum_terverifikasi' && item.whatsappReplyUrl && (
                <a
                  className="admin-infaq-btn"
                  href={item.whatsappReplyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  <span>Kirim WA</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
            </>
          ) : (
            <>
              {item.receiptId && (
                <button
                  type="button"
                  className="admin-infaq-btn admin-infaq-btn--primary"
                  disabled={Boolean(exportingKey)}
                  onClick={() => onDownload(item)}
                >
                  {exportingKey === downloadKey
                    ? <LoaderCircle size={15} className="admin-infaq-spinner" aria-hidden="true" />
                    : <Download size={15} aria-hidden="true" />}
                  <span>{exportingKey === downloadKey ? 'Membuat PNG…' : 'Unduh Kwitansi PNG'}</span>
                </button>
              )}
              {item.whatsappReplyUrl && (
                <a
                  className="admin-infaq-btn"
                  href={item.whatsappReplyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  <span>Kirim WA</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
              {item.receiptId && supportsShare && (
                <button
                  type="button"
                  className="admin-infaq-btn"
                  disabled={Boolean(exportingKey)}
                  onClick={() => onShare(item)}
                >
                  {exportingKey === shareKey
                    ? <LoaderCircle size={15} className="admin-infaq-spinner" aria-hidden="true" />
                    : <Share2 size={15} aria-hidden="true" />}
                  <span>{exportingKey === shareKey ? 'Menyiapkan…' : 'Bagikan'}</span>
                </button>
              )}
              {item.receiptId && (
                <Link
                  className="admin-infaq-btn admin-infaq-btn--subtle"
                  to={`/admin/kwitansi?receipt=${encodeURIComponent(item.receiptId)}`}
                  onClick={onClose}
                >
                  <Receipt size={15} aria-hidden="true" />
                  <span>Buka di Menu Kwitansi</span>
                </Link>
              )}
              {item.transactionId && (
                <Link
                  className="admin-infaq-btn admin-infaq-btn--subtle"
                  to={`/admin/laporan/transaksi/${encodeURIComponent(item.transactionId)}`}
                  onClick={onClose}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span>Detail Transaksi</span>
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}

function VerifyConfirmationDialog({ item, categories, onConfirm, onClose }) {
  const dialogRef = useRef(null)
  const [verifiedAmount, setVerifiedAmount] = useState(String(item.claimedAmount || ''))
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '')
  const [paymentMethod, setPaymentMethod] = useState(item.paymentMethod || 'Transfer Bank')
  const [adminNote, setAdminNote] = useState(item.adminNote || '')
  const [noteExpanded, setNoteExpanded] = useState(() => Boolean(String(item.adminNote || '').trim()))
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const showNoteInput = noteExpanded || Boolean(String(adminNote).trim()) || Boolean(errors.adminNote)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      document.body.style.overflow = overflow
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    const nextErrors = {}
    if (!/^\d{1,12}$/.test(String(verifiedAmount)) || Number(verifiedAmount) <= 0) {
      nextErrors.verifiedAmount = 'Masukkan nominal terverifikasi berupa rupiah bulat positif.'
    }
    if (!categoryId || !categories.some((cat) => cat.id === categoryId)) {
      nextErrors.categoryId = 'Pilih kategori dana yang tersedia.'
    }
    if (!INFAQ_PAYMENT_METHODS.includes(paymentMethod)) {
      nextErrors.paymentMethod = 'Pilih metode pembayaran yang valid.'
    }
    if (adminNote.length > 500) {
      nextErrors.adminNote = 'Catatan admin maksimal 500 karakter.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setSubmitting(true)
    try {
      await onConfirm(item.id, {
        verifiedAmount: Number(verifiedAmount),
        categoryId,
        paymentMethod,
        adminNote,
      })
    } catch (cause) {
      setErrors({ form: cause.message || 'Gagal memverifikasi konfirmasi infaq.' })
      setSubmitting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="admin-infaq-dialog"
      aria-labelledby="admin-infaq-verify-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!submitting) onClose()
      }}
    >
      <header className="admin-infaq-dialog-header">
        <div>
          <h3 id="admin-infaq-verify-title">Verifikasi &amp; Catat Infaq</h3>
          <p>{item.kodeReferensi} · {item.donorName}</p>
        </div>
        <button type="button" className="admin-infaq-dialog-close" disabled={submitting} onClick={onClose} aria-label="Tutup dialog verifikasi">
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <form className="admin-infaq-dialog-body" noValidate onSubmit={handleSubmit} aria-busy={submitting}>
        <dl className="admin-infaq-dialog-summary">
          <div>
            <dt>Pemberi Infaq</dt>
            <dd>{item.donorName}{item.isAnonymous ? ' (Anonim)' : ''}</dd>
          </div>
          <div>
            <dt>Nominal Klaim</dt>
            <dd>{formatRupiah(item.claimedAmount)}</dd>
          </div>
          <div>
            <dt>Nomor WhatsApp</dt>
            <dd>{item.whatsappNumber}</dd>
          </div>
          <div>
            <dt>Metode Klaim</dt>
            <dd>{item.paymentMethod}</dd>
          </div>
          {item.note && (
            <div className="admin-infaq-dialog-summary-full">
              <dt>Catatan Pemberi Infaq</dt>
              <dd>{item.note}</dd>
            </div>
          )}
        </dl>

        <div className="admin-infaq-field">
          <label htmlFor="admin-infaq-verified-amount">Nominal Terverifikasi<span aria-hidden="true">*</span></label>
          <AdminRupiahInput
            id="admin-infaq-verified-amount"
            name="verifiedAmount"
            value={verifiedAmount}
            required
            disabled={submitting}
            onChange={(event) => {
              setVerifiedAmount(event.target.value)
              setErrors((prev) => ({ ...prev, verifiedAmount: '', form: '' }))
            }}
          />
          <small>Sesuaikan jika nominal mutasi yang masuk berbeda dengan klaim awal.</small>
          {errors.verifiedAmount && <p className="admin-infaq-error" role="alert">{errors.verifiedAmount}</p>}
        </div>

        <div className="admin-infaq-dialog-row">
          <div className="admin-infaq-field">
            <label htmlFor="admin-infaq-category">Kategori Dana<span aria-hidden="true">*</span></label>
            <CustomSelect
              id="admin-infaq-category"
              name="categoryId"
              required
              compact
              disabled={submitting}
              value={categoryId}
              placeholder="Pilih Kategori Dana"
              ariaLabel="Kategori Dana"
              ariaInvalid={Boolean(errors.categoryId)}
              options={categories.map((cat) => ({ value: cat.id, label: cat.label }))}
              onChange={(nextVal) => {
                setCategoryId(nextVal)
                setErrors((prev) => ({ ...prev, categoryId: '', form: '' }))
              }}
            />
            {errors.categoryId && <p className="admin-infaq-error" role="alert">{errors.categoryId}</p>}
          </div>

          <div className="admin-infaq-field">
            <label htmlFor="admin-infaq-method">Metode Pembayaran<span aria-hidden="true">*</span></label>
            <CustomSelect
              id="admin-infaq-method"
              name="paymentMethod"
              required
              compact
              disabled={submitting}
              value={paymentMethod}
              ariaLabel="Metode Pembayaran"
              ariaInvalid={Boolean(errors.paymentMethod)}
              options={INFAQ_PAYMENT_METHODS.map((method) => ({ value: method, label: method }))}
              onChange={(nextVal) => {
                setPaymentMethod(nextVal)
                setErrors((prev) => ({ ...prev, paymentMethod: '', form: '' }))
              }}
            />
            {errors.paymentMethod && <p className="admin-infaq-error" role="alert">{errors.paymentMethod}</p>}
          </div>
        </div>

        <div className="admin-infaq-field">
          {showNoteInput ? (
            <>
              <label htmlFor="admin-infaq-admin-note">Catatan Admin (Opsional)</label>
              <textarea
                id="admin-infaq-admin-note"
                name="adminNote"
                rows={2}
                maxLength={500}
                disabled={submitting}
                value={adminNote}
                placeholder="Catatan verifikasi internal (mis. mutasi BSI terkonfirmasi)"
                onChange={(event) => {
                  setAdminNote(event.target.value)
                  setErrors((prev) => ({ ...prev, adminNote: '', form: '' }))
                }}
              />
              {errors.adminNote && <p className="admin-infaq-error" role="alert">{errors.adminNote}</p>}
            </>
          ) : (
            <button
              type="button"
              className="admin-crud-notes-toggle"
              disabled={submitting}
              onClick={() => setNoteExpanded(true)}
            >
              <Plus size={14} aria-hidden="true" />
              Tambah catatan admin (opsional)
            </button>
          )}
        </div>

        <p className="admin-infaq-dialog-hint">
          Aksi ini akan mencatat transaksi pemasukan (<strong>Infaq dari {item.isAnonymous ? 'Hamba Allah' : item.donorName}</strong>) ke kas masjid serta menerbitkan kwitansi resmi secara atomik.
        </p>

        {errors.form && <p className="admin-infaq-error" role="alert">{errors.form}</p>}

        <footer className="admin-infaq-dialog-footer">
          <button type="button" className="admin-infaq-btn" disabled={submitting} onClick={onClose}>Batal</button>
          <button type="submit" className="admin-infaq-btn admin-infaq-btn--primary" disabled={submitting}>
            <CheckCircle2 size={16} aria-hidden="true" />
            {submitting ? 'Memverifikasi…' : 'Verifikasi & Catat'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

function UnverifiedConfirmationDialog({ item, onConfirm, onClose }) {
  const dialogRef = useRef(null)
  const [adminNote, setAdminNote] = useState(item.adminNote || '')
  const [noteExpanded, setNoteExpanded] = useState(() => Boolean(String(item.adminNote || '').trim()))
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const showNoteInput = noteExpanded || Boolean(String(adminNote).trim()) || Boolean(error)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      document.body.style.overflow = overflow
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    if (adminNote.length > 500) {
      setError('Catatan admin maksimal 500 karakter.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await onConfirm(item.id, { adminNote })
    } catch (cause) {
      setError(cause.message || 'Gagal memperbarui status konfirmasi infaq.')
      setSubmitting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="admin-infaq-dialog"
      aria-labelledby="admin-infaq-unverified-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!submitting) onClose()
      }}
    >
      <header className="admin-infaq-dialog-header">
        <div>
          <h3 id="admin-infaq-unverified-title">Tandai Belum Terverifikasi</h3>
          <p>{item.kodeReferensi} · {item.donorName}</p>
        </div>
        <button type="button" className="admin-infaq-dialog-close" disabled={submitting} onClick={onClose} aria-label="Tutup dialog">
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <form className="admin-infaq-dialog-body" noValidate onSubmit={handleSubmit} aria-busy={submitting}>
        <p className="admin-infaq-dialog-hint admin-infaq-dialog-hint--warning">
          Status akan ditandai sebagai <strong>Belum Terverifikasi</strong>. Saldo kas dan daftar kwitansi tidak berubah. Anda dapat langsung mengirim pesan WhatsApp kepada pemberi infaq untuk meminta bukti transfer/QRIS.
        </p>

        <div className="admin-infaq-field">
          {showNoteInput ? (
            <>
              <label htmlFor="admin-infaq-unverified-note">Catatan Admin (Opsional)</label>
              <textarea
                id="admin-infaq-unverified-note"
                name="adminNote"
                rows={2}
                maxLength={500}
                disabled={submitting}
                value={adminNote}
                placeholder="Contoh: Mutasi belum ditemukan di rekening BPD DIY, mohon kirim bukti transfer."
                onChange={(event) => {
                  setAdminNote(event.target.value)
                  setError('')
                }}
              />
            </>
          ) : (
            <button
              type="button"
              className="admin-crud-notes-toggle"
              disabled={submitting}
              onClick={() => setNoteExpanded(true)}
            >
              <Plus size={14} aria-hidden="true" />
              Tambah catatan admin (opsional)
            </button>
          )}
        </div>

        {error && <p className="admin-infaq-error" role="alert">{error}</p>}

        <footer className="admin-infaq-dialog-footer">
          <button type="button" className="admin-infaq-btn" disabled={submitting} onClick={onClose}>Batal</button>
          <button type="submit" className="admin-infaq-btn admin-infaq-btn--warn" disabled={submitting}>
            <XCircle size={16} aria-hidden="true" />
            {submitting ? 'Menyimpan…' : 'Tandai Belum Terverifikasi'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export default function AdminInfaqConfirmationPage() {
  const { dashboard, reloadWorkspace, setPendingInfaqCount } = useOutletContext()
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [items, setItems] = useState([])
  const [counts, setCounts] = useState({ all: 0, menunggu: 0, terverifikasi: 0, belum_terverifikasi: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedItem, setSelectedItem] = useState(null)
  const [verifyingItem, setVerifyingItem] = useState(null)
  const [unverifyingItem, setUnverifyingItem] = useState(null)
  const [actionResult, setActionResult] = useState(null)
  const [copiedBanner, setCopiedBanner] = useState(false)
  const [exportingKey, setExportingKey] = useState('')
  const [receiptToast, setReceiptToast] = useState(null)
  const detailReturnFocusRef = useRef(null)
  const bannerRef = useRef(null)
  const logoSrcRef = useRef(DEFAULT_RECEIPT_LOGO_SRC)
  const logoPromiseRef = useRef(null)
  const receiptCacheRef = useRef(new Map())
  const receiptsLoadedRef = useRef(false)
  const exportControllerRef = useRef(null)
  const supportsShare = useMemo(() => canShareReceiptFile(), [])

  useEffect(() => () => exportControllerRef.current?.abort(), [])

  useEffect(() => {
    if (dataSource === 'mock') {
      logoSrcRef.current = DEFAULT_RECEIPT_LOGO_SRC
      logoPromiseRef.current = Promise.resolve(DEFAULT_RECEIPT_LOGO_SRC)
      return undefined
    }
    const controller = new AbortController()
    const promise = getAdminProfile({ signal: controller.signal })
      .then((profile) => {
        const uploadedLogo = resolveUploadedImage(profile?.logoPath)
        const resolved = uploadedLogo || DEFAULT_RECEIPT_LOGO_SRC
        logoSrcRef.current = resolved
        return resolved
      })
      .catch(() => {
        logoSrcRef.current = DEFAULT_RECEIPT_LOGO_SRC
        return DEFAULT_RECEIPT_LOGO_SRC
      })
    logoPromiseRef.current = promise
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!receiptToast) return undefined
    const timer = setTimeout(() => setReceiptToast(null), 4000)
    return () => clearTimeout(timer)
  }, [receiptToast])

  useEffect(() => {
    if (!actionResult) return
    const node = bannerRef.current
    if (!node || typeof node.getBoundingClientRect !== 'function') return
    const rect = node.getBoundingClientRect()
    const topbar = document.querySelector('.admin-topbar')
    const offset = topbar ? topbar.getBoundingClientRect().height + 12 : 12
    if (rect.top < offset || rect.bottom > window.innerHeight) {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      node.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    }
  }, [actionResult])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 180)
    return () => clearTimeout(timer)
  }, [searchInput])

  const [reloadTick, setReloadTick] = useState(0)

  const refreshConfirmations = useCallback(async ({ signal } = {}) => {
    const data = await listAdminInfaqConfirmations(
      { status: statusFilter === 'all' ? '' : statusFilter, search: debouncedSearch },
      { signal }
    )
    if (signal?.aborted) return null
    setItems(data.items)
    setCounts(data.counts)
    setPendingInfaqCount?.(Number(data.pendingCount ?? data.counts?.menunggu ?? 0))
    return data
  }, [statusFilter, debouncedSearch, setPendingInfaqCount])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    listAdminInfaqConfirmations(
      { status: statusFilter === 'all' ? '' : statusFilter, search: debouncedSearch },
      { signal: controller.signal }
    )
      .then((data) => {
        if (!active || controller.signal.aborted) return
        setError('')
        setItems(data.items)
        setCounts(data.counts)
        setPendingInfaqCount?.(Number(data.pendingCount ?? data.counts?.menunggu ?? 0))
        setLoading(false)
      })
      .catch((cause) => {
        if (!active || controller.signal.aborted) return
        setError(cause.message || 'Gagal memuat daftar konfirmasi infaq.')
        setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [statusFilter, debouncedSearch, reloadTick, setPendingInfaqCount])

  const loadConfirmations = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      await refreshConfirmations()
    } catch (cause) {
      setError(cause.message || 'Gagal memuat daftar konfirmasi infaq.')
    } finally {
      setLoading(false)
    }
  }, [refreshConfirmations])

  async function handleVerifyConfirm(id, payload) {
    const res = await verifyAdminInfaqConfirmation(id, payload)
    const receiptView = res.receipt ? toReceiptView(res.receipt) : null
    if (receiptView?.id) {
      receiptCacheRef.current.set(String(receiptView.id), receiptView)
    }
    setVerifyingItem(null)
    setCopiedBanner(false)
    setActionResult({
      kind: 'verified',
      kodeReferensi: res.confirmation.kodeReferensi,
      donorName: res.confirmation.donorName,
      amount: res.confirmation.verifiedAmount,
      receiptId: receiptView?.id || res.confirmation.receiptId,
      receiptNumber: receiptView?.number || res.confirmation.receiptNumber,
      receipt: receiptView,
      transactionId: res.transaction?.id || res.confirmation.transactionId,
      whatsappUrl: res.whatsappUrl,
      whatsappMessage: res.whatsappMessage,
    })
    await Promise.all([loadConfirmations(), reloadWorkspace?.()])
  }

  async function resolveReceiptForExport({ receiptId, directReceipt, item, signal }) {
    if (directReceipt) return directReceipt
    const key = receiptId ? String(receiptId) : ''
    if (key && receiptCacheRef.current.has(key)) {
      return receiptCacheRef.current.get(key)
    }
    if (dataSource !== 'mock' && key && !receiptsLoadedRef.current) {
      const list = await getAdminReceipts({ signal })
      receiptCacheRef.current.clear()
      for (const entry of list) {
        if (entry?.id) receiptCacheRef.current.set(String(entry.id), entry)
      }
      receiptsLoadedRef.current = true
      if (receiptCacheRef.current.has(key)) {
        return receiptCacheRef.current.get(key)
      }
    }
    return buildFallbackReceiptFromInfaqItem(item)
  }

  async function handleExportReceipt({ key, receiptId, directReceipt = null, item = null, mode = 'download' }) {
    if (exportControllerRef.current) return
    const controller = new AbortController()
    exportControllerRef.current = controller
    setExportingKey(key)
    setReceiptToast(null)
    try {
      const [receiptData, resolvedLogo] = await Promise.all([
        resolveReceiptForExport({ receiptId, directReceipt, item, signal: controller.signal }),
        logoPromiseRef.current ? logoPromiseRef.current : Promise.resolve(logoSrcRef.current),
      ])
      controller.signal.throwIfAborted()
      if (!receiptData) {
        throw new Error('Data kwitansi tidak ditemukan.')
      }
      if (receiptData.status === 'Dibatalkan') {
        throw new Error(`Kwitansi No. ${receiptData.number || 'ini'} sudah dibatalkan sehingga tidak dapat diunduh.`)
      }

      const file = await exportReceiptDocumentToPng({
        receipt: receiptData,
        logoSrc: resolvedLogo || DEFAULT_RECEIPT_LOGO_SRC,
        signal: controller.signal,
      })
      controller.signal.throwIfAborted()

      const numberLabel = receiptData.number ? ` No. ${receiptData.number}` : ''
      if (mode === 'share') {
        const shareResult = await shareReceiptPngFile({
          blob: file.blob,
          filename: file.filename,
          receipt: receiptData,
        })
        if (shareResult.status === 'shared') {
          setReceiptToast({ type: 'success', message: `Kwitansi${numberLabel} siap dibagikan.` })
        } else if (shareResult.status === 'fallback') {
          downloadReportFile(file)
          setReceiptToast({
            type: 'success',
            message: `Berbagi langsung tidak didukung saat ini; Kwitansi${numberLabel} berhasil diunduh sebagai PNG.`,
          })
        }
        return
      }

      downloadReportFile(file)
      setReceiptToast({ type: 'success', message: `Kwitansi${numberLabel} berhasil diunduh.` })
    } catch (cause) {
      if (!controller.signal.aborted) {
        setReceiptToast({
          type: 'error',
          message: `Kwitansi gagal diunduh. ${cause?.message || 'Silakan coba lagi.'}`,
        })
      }
    } finally {
      exportControllerRef.current = null
      if (!controller.signal.aborted) setExportingKey('')
    }
  }

  async function handleUnverifiedConfirm(id, payload) {
    const res = await markAdminInfaqUnverified(id, payload)
    setUnverifyingItem(null)
    setCopiedBanner(false)
    setActionResult({
      kind: 'unverified',
      kodeReferensi: res.confirmation.kodeReferensi,
      donorName: res.confirmation.donorName,
      amount: res.confirmation.claimedAmount,
      whatsappUrl: res.whatsappUrl,
      whatsappMessage: res.whatsappMessage,
    })
    await loadConfirmations()
  }

  async function copyBannerMessage() {
    if (!actionResult?.whatsappMessage) return
    try {
      await navigator.clipboard.writeText(actionResult.whatsappMessage)
      setCopiedBanner(true)
      setTimeout(() => setCopiedBanner(false), 2500)
    } catch {
      setCopiedBanner(false)
    }
  }

  const categories = dashboard?.categories || []

  return (
    <div className="admin-infaq">
      <header className="admin-infaq-header">
        <div>
          <h2>Konfirmasi Infaq</h2>
          <p>
            Kelola konfirmasi infaq masuk dari jamaah, verifikasi mutasi untuk pencatatan kas &amp; kwitansi, serta kirim balasan WhatsApp.
          </p>
        </div>
        <button
          type="button"
          className="admin-infaq-btn"
          disabled={loading}
          onClick={() => {
            receiptsLoadedRef.current = false
            receiptCacheRef.current.clear()
            setLoading(true)
            setReloadTick((tick) => tick + 1)
          }}
        >
          <RefreshCw size={15} aria-hidden="true" />
          Muat Ulang
        </button>
      </header>

      <section className="admin-infaq-stats" aria-label="Ringkasan status konfirmasi infaq">
        <article className="admin-infaq-stat admin-infaq-stat--waiting">
          <span className="admin-infaq-stat-icon"><Clock size={20} aria-hidden="true" /></span>
          <div>
            <small>Menunggu Verifikasi</small>
            <strong>{counts.menunggu}</strong>
          </div>
        </article>
        <article className="admin-infaq-stat admin-infaq-stat--verified">
          <span className="admin-infaq-stat-icon"><CheckCircle2 size={20} aria-hidden="true" /></span>
          <div>
            <small>Terverifikasi</small>
            <strong>{counts.terverifikasi}</strong>
          </div>
        </article>
        <article className="admin-infaq-stat admin-infaq-stat--unverified">
          <span className="admin-infaq-stat-icon"><XCircle size={20} aria-hidden="true" /></span>
          <div>
            <small>Belum Terverifikasi</small>
            <strong>{counts.belum_terverifikasi}</strong>
          </div>
        </article>
      </section>

      <InfaqActionResultBanner
        bannerRef={bannerRef}
        actionResult={actionResult}
        supportsShare={supportsShare}
        exportingKey={exportingKey}
        copiedBanner={copiedBanner}
        onDownload={() => handleExportReceipt({
          key: 'banner:download',
          receiptId: actionResult.receiptId,
          directReceipt: actionResult.receipt,
          mode: 'download',
        })}
        onShare={() => handleExportReceipt({
          key: 'banner:share',
          receiptId: actionResult.receiptId,
          directReceipt: actionResult.receipt,
          mode: 'share',
        })}
        onCopy={copyBannerMessage}
        onClose={() => setActionResult(null)}
      />

      <section className="admin-panel admin-infaq-panel" aria-label="Daftar konfirmasi infaq">
        <div className="admin-infaq-toolbar">
          <div className="admin-infaq-tabs" role="tablist" aria-label="Filter status konfirmasi infaq">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.id}
                className={statusFilter === tab.id ? 'is-active' : undefined}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
                <span>{counts[tab.id] ?? 0}</span>
              </button>
            ))}
          </div>

          <label className="admin-infaq-search">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Cari konfirmasi infaq</span>
            <input
              type="search"
              maxLength={120}
              placeholder="Cari kode INF, nama, nomor WA, atau catatan…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
        </div>

        {dataSource === 'mock' && (
          <p className="admin-infaq-notice">
            Mode simulasi aktif. Data konfirmasi infaq nyata hanya tersedia pada mode API dengan database MariaDB.
          </p>
        )}

        {error ? (
          <p className="admin-infaq-state admin-infaq-state--error" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            {error}
          </p>
        ) : loading ? (
          <p className="admin-infaq-state" role="status">Memuat daftar konfirmasi infaq…</p>
        ) : items.length === 0 ? (
          <div className="admin-infaq-empty">
            <strong>Belum ada data konfirmasi infaq</strong>
            <p>
              {debouncedSearch || statusFilter !== 'all'
                ? 'Tidak ada konfirmasi infaq yang cocok dengan filter atau kata kunci saat ini.'
                : 'Konfirmasi infaq yang dikirim jamaah melalui halaman publik akan tampil di sini.'}
            </p>
          </div>
        ) : (
          <ul className="admin-infaq-list">
            {items.map((item) => (
              <InfaqListRow
                key={item.id}
                item={item}
                onSelect={(chosen, triggerEl) => {
                  detailReturnFocusRef.current = triggerEl
                  setSelectedItem(chosen)
                }}
              />
            ))}
          </ul>
        )}
      </section>

      {selectedItem && (
        <InfaqDetailDialog
          item={selectedItem}
          supportsShare={supportsShare}
          exportingKey={exportingKey}
          returnFocusRef={detailReturnFocusRef}
          onVerify={(target) => {
            setSelectedItem(null)
            setVerifyingItem(target)
          }}
          onUnverify={(target) => {
            setSelectedItem(null)
            setUnverifyingItem(target)
          }}
          onDownload={(target) => handleExportReceipt({
            key: `item:${target.id}:download`,
            receiptId: target.receiptId,
            item: target,
            mode: 'download',
          })}
          onShare={(target) => handleExportReceipt({
            key: `item:${target.id}:share`,
            receiptId: target.receiptId,
            item: target,
            mode: 'share',
          })}
          onClose={() => setSelectedItem(null)}
        />
      )}

      {verifyingItem && (
        <VerifyConfirmationDialog
          item={verifyingItem}
          categories={categories}
          onConfirm={handleVerifyConfirm}
          onClose={() => setVerifyingItem(null)}
        />
      )}

      {unverifyingItem && (
        <UnverifiedConfirmationDialog
          item={unverifyingItem}
          onConfirm={handleUnverifiedConfirm}
          onClose={() => setUnverifyingItem(null)}
        />
      )}

      {receiptToast && (
        <div
          className={`admin-infaq-toast admin-infaq-toast--${receiptToast.type}`}
          role={receiptToast.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {receiptToast.type === 'success'
            ? <Download size={18} aria-hidden="true" />
            : <CircleAlert size={18} aria-hidden="true" />}
          <span>{receiptToast.message}</span>
        </div>
      )}
    </div>
  )
}
