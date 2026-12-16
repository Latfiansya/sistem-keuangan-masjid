import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ArrowRightLeft, ChevronRight, Plus, TriangleAlert, X } from 'lucide-react'
import AdminRupiahInput from './AdminRupiahInput.jsx'
import CustomDatePicker from './CustomDatePicker.jsx'
import CustomSelect from './CustomSelect.jsx'
import { getLocalTransactionDate } from '../services/adminTransactionService.js'
import { createAdminTransfer, deleteAdminTransfer, getCategoryBalance, validateAdminTransfer } from '../services/adminTransferService.js'
import { formatReportDate, formatRupiah } from '../utils/reportFormatters.js'
import { dataSource } from '../utils/env.js'
import './AdminModalDialog.css'
import './AdminTransfer.css'

// Dialog tambah transfer dana atau konfirmasi hapus transfer.
export function AdminTransferDialog({ mode, transfer, categories, onDone, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const deleting = mode === 'delete'
  const dialogKey = `${mode}:${transfer?.id ?? ''}`
  const [values, setValues] = useState(() => ({ date: getLocalTransactionDate(), fromCategoryId: '', toCategoryId: '', amount: '', note: '' }))
  const [deleteConfirmationState, setDeleteConfirmationState] = useState(() => ({ key: dialogKey, value: '' }))
  const [noteExpanded, setNoteExpanded] = useState(false)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const fromCategory = categories.find((category) => category.id === values.fromCategoryId)
  const showNoteInput = noteExpanded || Boolean(String(values.note ?? '').trim()) || Boolean(errors.note)
  const deleteConfirmation = deleteConfirmationState.key === dialogKey ? deleteConfirmationState.value : ''
  const canConfirmDelete = deleteConfirmation.trim() === 'HAPUS'

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector(deleting ? '#admin-transfer-delete-confirmation' : 'input:not([type="hidden"])')?.focus()
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [deleting, returnFocusRef])

  function change(name, value) {
    setValues((previous) => {
      const next = { ...previous, [name]: value }
      if (name === 'fromCategoryId' && value && previous.toCategoryId === value) {
        next.toCategoryId = ''
      }
      return next
    })
    setErrors((previous) => ({
      ...previous,
      [name]: '',
      ...(name === 'fromCategoryId' ? { toCategoryId: '' } : {}),
      form: '',
    }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submitting) return
    if (deleting) {
      if (!canConfirmDelete) return
    } else {
      const validation = validateAdminTransfer(values, categories)
      setErrors(validation)
      const firstInvalid = Object.keys(validation)[0]
      if (firstInvalid) {
        dialogRef.current.querySelector(`[data-field-focus="${firstInvalid}"], [name="${firstInvalid}"]:not([type="hidden"])`)?.focus()
        return
      }
    }
    setSubmitting(true)
    try {
      if (deleting) await deleteAdminTransfer(transfer.id)
      else await createAdminTransfer(values, categories)
      await onDone(mode)
    } catch (cause) {
      setErrors({ form: cause.message })
    } finally {
      setSubmitting(false)
    }
  }

  const field = (name) => ({
    id: `admin-transfer-${name}`,
    name,
    disabled: submitting,
    value: values[name],
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `admin-transfer-${name}-error` : undefined,
    onChange: (event) => change(name, event.target.value),
  })
  const error = (name) => errors[name] && <p id={`admin-transfer-${name}-error`} className="admin-crud-error" role="alert">{errors[name]}</p>

  return (
    <dialog ref={dialogRef} className={`admin-crud-dialog${deleting ? ' admin-crud-dialog--delete' : ' admin-transfer-dialog'}`} aria-labelledby="admin-transfer-dialog-title" onCancel={(event) => { event.preventDefault(); if (!submitting) onClose() }}>
      <header>
        <h2 id="admin-transfer-dialog-title">{deleting ? 'Hapus Transfer Dana?' : 'Transfer Dana'}</h2>
        <button type="button" disabled={submitting} aria-label="Tutup dialog transfer dana" onClick={onClose}><X size={22} aria-hidden="true" /></button>
      </header>
      <form noValidate onSubmit={submit} aria-busy={submitting}>
        {deleting ? (
          <>
            <div className="admin-crud-warning">
              <TriangleAlert size={22} aria-hidden="true" />
              <p>Hapus transfer <strong>{formatRupiah(transfer.amount)}</strong> dari {transfer.fromCategoryLabel} ke {transfer.toCategoryLabel} ({formatReportDate(transfer.date)})? Saldo kedua kategori akan dikembalikan. Penghapusan ditolak bila saldo kategori tujuan sudah terpakai.</p>
            </div>
            <div className="admin-crud-field admin-transfer-delete-confirm">
              <label htmlFor="admin-transfer-delete-confirmation">Ketik HAPUS untuk konfirmasi</label>
              <input
                id="admin-transfer-delete-confirmation"
                name="deleteConfirmation"
                autoComplete="off"
                disabled={submitting}
                value={deleteConfirmation}
                placeholder="HAPUS"
                onChange={(event) => {
                  setDeleteConfirmationState({ key: dialogKey, value: event.target.value })
                  setErrors((previous) => ({ ...previous, form: '' }))
                }}
              />
              <small>Gunakan huruf kapital, tanpa spasi tambahan.</small>
            </div>
          </>
        ) : (
          <>
            <div className="admin-transfer-row">
              <div className="admin-crud-field">
                <label htmlFor="admin-transfer-amount">Nominal<span aria-hidden="true">*</span></label>
                <AdminRupiahInput {...field('amount')} />
                {error('amount')}
              </div>
              <div className="admin-crud-field">
                <label htmlFor="admin-transfer-date">Tanggal<span aria-hidden="true">*</span></label>
                <CustomDatePicker
                  id="admin-transfer-date"
                  name="date"
                  required
                  compact
                  disabled={submitting}
                  value={values.date}
                  ariaLabel="Tanggal Transfer"
                  ariaInvalid={Boolean(errors.date)}
                  ariaDescribedBy={errors.date ? 'admin-transfer-date-error' : undefined}
                  onChange={(nextDate) => change('date', nextDate)}
                />
                {error('date')}
              </div>
            </div>
            <div className="admin-crud-field">
              <div className="admin-transfer-field-head">
                <label htmlFor="admin-transfer-fromCategoryId">Dari Kategori<span aria-hidden="true">*</span></label>
                {fromCategory && (
                  <span className="admin-transfer-balance-pill">
                    Saldo: <strong>{formatRupiah(getCategoryBalance(fromCategory))}</strong>
                  </span>
                )}
              </div>
              <CustomSelect
                id="admin-transfer-fromCategoryId"
                name="fromCategoryId"
                required
                compact
                disabled={submitting}
                value={values.fromCategoryId}
                placeholder="Pilih kategori asal"
                ariaLabel="Dari Kategori"
                ariaInvalid={Boolean(errors.fromCategoryId)}
                ariaDescribedBy={errors.fromCategoryId ? 'admin-transfer-fromCategoryId-error' : undefined}
                options={categories.map((category) => ({ value: category.id, label: category.label }))}
                onChange={(nextCategory) => change('fromCategoryId', nextCategory)}
              />
              {error('fromCategoryId')}
            </div>
            <div className="admin-crud-field admin-transfer-category-field">
              <label htmlFor="admin-transfer-toCategoryId">Ke Kategori<span aria-hidden="true">*</span></label>
              <CustomSelect
                id="admin-transfer-toCategoryId"
                name="toCategoryId"
                required
                compact
                disabled={submitting}
                value={values.toCategoryId}
                placeholder="Pilih kategori tujuan"
                ariaLabel="Ke Kategori"
                ariaInvalid={Boolean(errors.toCategoryId)}
                ariaDescribedBy={errors.toCategoryId ? 'admin-transfer-toCategoryId-error' : undefined}
                options={categories.map((category) => ({
                  value: category.id,
                  label: category.label,
                  disabled: Boolean(values.fromCategoryId) && values.fromCategoryId === category.id,
                }))}
                onChange={(nextCategory) => change('toCategoryId', nextCategory)}
              />
              {error('toCategoryId')}
            </div>
            <div className="admin-crud-field">
              {showNoteInput ? (
                <>
                  <label htmlFor="admin-transfer-note">Keterangan (Opsional)</label>
                  <textarea {...field('note')} rows={2} maxLength={255} placeholder="Contoh: Dana tambahan untuk pemeliharaan" />
                  {error('note')}
                </>
              ) : (
                <button
                  type="button"
                  className="admin-crud-notes-toggle"
                  disabled={submitting}
                  onClick={() => setNoteExpanded(true)}
                >
                  <Plus size={14} aria-hidden="true" />
                  Tambah keterangan (opsional)
                </button>
              )}
            </div>
            {dataSource === 'mock' && (
              <p className="admin-transfer-help">Mode simulasi: transfer hanya tercatat selama sesi admin.</p>
            )}
          </>
        )}
        {errors.form && <p className="admin-crud-error" role="alert">{errors.form}</p>}
        <footer>
          <button type="button" className="admin-crud-cancel" disabled={submitting} onClick={onClose}>Batal</button>
          <button type="submit" className={deleting ? 'admin-crud-delete-confirm' : 'admin-crud-save'} disabled={submitting || (deleting && !canConfirmDelete)}>
            {submitting ? (deleting ? 'Menghapus…' : 'Memproses…') : deleting ? 'Hapus Transfer' : 'Simpan Transfer'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

// Panel riwayat transfer dana antar kategori.
export function AdminTransferHistory({ transfers, error }) {
  return (
    <section className="admin-panel admin-transfer-history" aria-labelledby="admin-transfer-history-title">
      <div className="admin-transfer-history-heading">
        <h2 id="admin-transfer-history-title">Riwayat Transfer Dana</h2>
        <p>Perpindahan saldo antar kategori dana; tidak dihitung sebagai pemasukan atau pengeluaran.</p>
      </div>
      {error ? <p className="admin-transfer-state" role="alert">{error}</p>
        : !transfers ? <p className="admin-transfer-state" role="status">Memuat riwayat transfer…</p>
          : !transfers.length ? <p className="admin-transfer-state">Belum ada transfer dana.</p>
            : (
              <ul className="admin-transfer-list">
                {transfers.map((transfer) => (
                  <li key={transfer.id} className="admin-transfer-item">
                    <span className="admin-transfer-icon"><ArrowRightLeft size={18} strokeWidth={2.2} aria-hidden="true" /></span>
                    <div className="admin-transfer-copy">
                      <p className="admin-transfer-route">{transfer.fromCategoryLabel}<ArrowRight size={14} aria-label="ke" />{transfer.toCategoryLabel}</p>
                      <p className="admin-transfer-meta"><time dateTime={transfer.date}>{formatReportDate(transfer.date)}</time>{transfer.note && <> · {transfer.note}</>}</p>
                    </div>
                    <strong className="admin-transfer-amount">{formatRupiah(transfer.amount)}</strong>
                    <Link
                      className="admin-transfer-detail-link"
                      to={`/admin/kelola-dana/transfer/${encodeURIComponent(transfer.id)}`}
                      aria-label={`Lihat detail transfer ${formatRupiah(transfer.amount)} dari ${transfer.fromCategoryLabel} ke ${transfer.toCategoryLabel}`}
                    >
                      Lihat Detail
                      <ChevronRight size={15} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
    </section>
  )
}
