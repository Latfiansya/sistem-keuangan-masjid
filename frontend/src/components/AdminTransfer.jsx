import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowRightLeft, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import AdminRupiahInput from './AdminRupiahInput.jsx'
import CustomDatePicker from './CustomDatePicker.jsx'
import { getLocalTransactionDate } from '../services/adminTransactionService.js'
import { createAdminTransfer, deleteAdminTransfer, getCategoryBalance, validateAdminTransfer } from '../services/adminTransferService.js'
import { adminCategoryColorStyle } from '../utils/adminCategoryColors.js'
import { formatReportDate, formatRupiah } from '../utils/reportFormatters.js'
import { dataSource } from '../utils/env.js'
import './AdminModalDialog.css'
import './AdminTransfer.css'

// Dialog tambah transfer dana atau konfirmasi hapus transfer.
export function AdminTransferDialog({ mode, transfer, categories, onDone, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const deleting = mode === 'delete'
  const [values, setValues] = useState(() => ({ date: getLocalTransactionDate(), fromCategoryId: '', toCategoryId: '', amount: '', note: '' }))
  const [noteExpanded, setNoteExpanded] = useState(false)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const fromCategory = categories.find((category) => category.id === values.fromCategoryId)
  const showNoteInput = noteExpanded || Boolean(String(values.note ?? '').trim()) || Boolean(errors.note)

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector(deleting ? '.admin-crud-cancel' : 'input:not([type="hidden"])')?.focus()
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
    if (!deleting) {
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
    <dialog ref={dialogRef} className={`admin-crud-dialog${deleting ? ' admin-crud-dialog--delete' : ''}`} aria-labelledby="admin-transfer-dialog-title" onCancel={(event) => { event.preventDefault(); if (!submitting) onClose() }}>
      <header>
        <h2 id="admin-transfer-dialog-title">{deleting ? 'Hapus Transfer Dana?' : 'Transfer Dana'}</h2>
        <button type="button" disabled={submitting} aria-label="Tutup dialog transfer dana" onClick={onClose}><X size={22} aria-hidden="true" /></button>
      </header>
      <form noValidate onSubmit={submit} aria-busy={submitting}>
        {deleting ? (
          <div className="admin-crud-warning">
            <TriangleAlert size={22} aria-hidden="true" />
            <p>Hapus transfer <strong>{formatRupiah(transfer.amount)}</strong> dari {transfer.fromCategoryLabel} ke {transfer.toCategoryLabel} ({formatReportDate(transfer.date)})? Saldo kedua kategori akan dikembalikan. Penghapusan ditolak bila saldo kategori tujuan sudah terpakai.</p>
          </div>
        ) : (
          <>
            <div className="admin-transfer-row">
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
              <div className="admin-crud-field">
                <label htmlFor="admin-transfer-amount">Nominal<span aria-hidden="true">*</span></label>
                <AdminRupiahInput {...field('amount')} />
                {error('amount')}
              </div>
            </div>
            <div className="admin-crud-field admin-transfer-radio-field">
              <div className="admin-transfer-radio-head">
                <span id="admin-transfer-fromCategoryId-label" className="admin-transfer-field-label">
                  Dari Kategori<span aria-hidden="true">*</span>
                </span>
                {fromCategory && (
                  <span className="admin-transfer-balance-pill">
                    Saldo: <strong>{formatRupiah(getCategoryBalance(fromCategory))}</strong>
                  </span>
                )}
              </div>
              <div
                id="admin-transfer-fromCategoryId"
                className="admin-transfer-radios"
                role="radiogroup"
                aria-labelledby="admin-transfer-fromCategoryId-label"
                aria-required="true"
                aria-invalid={Boolean(errors.fromCategoryId)}
                aria-describedby={errors.fromCategoryId ? 'admin-transfer-fromCategoryId-error' : undefined}
              >
                {categories.map((category, index) => {
                  const selected = values.fromCategoryId === category.id
                  const color = category.color || 'green'
                  return (
                    <label
                      key={category.id}
                      style={adminCategoryColorStyle(color)}
                      className={`admin-transfer-radio${selected ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="fromCategoryId"
                        value={category.id}
                        data-field-focus={index === 0 ? 'fromCategoryId' : undefined}
                        checked={selected}
                        disabled={submitting}
                        onChange={() => change('fromCategoryId', category.id)}
                      />
                      <span className="admin-transfer-radio-dot" aria-hidden="true" />
                      <span className="admin-transfer-radio-text">{category.label}</span>
                    </label>
                  )
                })}
              </div>
              {error('fromCategoryId')}
            </div>
            <div className="admin-crud-field admin-transfer-radio-field">
              <span id="admin-transfer-toCategoryId-label" className="admin-transfer-field-label">
                Ke Kategori<span aria-hidden="true">*</span>
              </span>
              <div
                id="admin-transfer-toCategoryId"
                className="admin-transfer-radios"
                role="radiogroup"
                aria-labelledby="admin-transfer-toCategoryId-label"
                aria-required="true"
                aria-invalid={Boolean(errors.toCategoryId)}
                aria-describedby={errors.toCategoryId ? 'admin-transfer-toCategoryId-error' : undefined}
              >
                {categories.map((category, index) => {
                  const selected = values.toCategoryId === category.id
                  const sameAsFrom = Boolean(values.fromCategoryId) && values.fromCategoryId === category.id
                  const color = category.color || 'green'
                  return (
                    <label
                      key={category.id}
                      style={adminCategoryColorStyle(color)}
                      className={`admin-transfer-radio${selected ? ' is-selected' : ''}${sameAsFrom ? ' is-disabled' : ''}`}
                    >
                      <input
                        type="radio"
                        name="toCategoryId"
                        value={category.id}
                        data-field-focus={index === 0 ? 'toCategoryId' : undefined}
                        checked={selected}
                        disabled={submitting || sameAsFrom}
                        onChange={() => change('toCategoryId', category.id)}
                      />
                      <span className="admin-transfer-radio-dot" aria-hidden="true" />
                      <span className="admin-transfer-radio-text">{category.label}</span>
                    </label>
                  )
                })}
              </div>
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
          <button type="submit" className={deleting ? 'admin-crud-delete-confirm' : 'admin-crud-save'} disabled={submitting}>
            {submitting ? 'Memproses…' : deleting ? 'Ya, Hapus Transfer' : 'Simpan Transfer'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

// Panel riwayat transfer dana antar kategori.
export function AdminTransferHistory({ transfers, error, onDelete }) {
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
                    <button type="button" className="admin-transfer-delete" aria-label={`Hapus transfer ${formatRupiah(transfer.amount)} dari ${transfer.fromCategoryLabel} ke ${transfer.toCategoryLabel}`} title="Hapus transfer" onClick={(event) => onDelete(transfer, event)}><Trash2 size={16} aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
    </section>
  )
}
