import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import AdminRupiahInput from './AdminRupiahInput.jsx'
import CustomDatePicker from './CustomDatePicker.jsx'
import CustomSelect from './CustomSelect.jsx'
import { emptyReceipt, getLocalReceiptDate, receiptDateFromIso, receiptDateToIso, receiptMethods, receiptTextLimits, receiptTypes, validateReceipt } from '../utils/adminReceipt.js'

// Mode API: menerbitkan/mengubah kwitansi mandiri (Pemasukan atau Pengeluaran) tanpa menambah transaksi di t_transaksi.
// Mode mock: hanya memperbarui pratinjau lokal.
export default function AdminReceiptForm({ receipt, mode = 'create', apiMode = false, onSave, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const editing = mode === 'edit'
  const [values, setValues] = useState(() => (editing || (receipt && !receipt.number)
    ? { ...emptyReceipt, ...receipt, type: receipt.type === 'pengeluaran' ? 'pengeluaran' : 'pemasukan' }
    : { ...emptyReceipt, date: getLocalReceiptDate() }))
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    const returnFocusTo = returnFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const viewport = window.visualViewport
    function updateViewport() {
      dialog.style.setProperty('--receipt-viewport-height', `${viewport?.height ?? window.innerHeight}px`)
      dialog.style.setProperty('--receipt-viewport-top', `${viewport?.offsetTop ?? 0}px`)
    }
    updateViewport()
    viewport?.addEventListener('resize', updateViewport)
    viewport?.addEventListener('scroll', updateViewport)
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => {
      viewport?.removeEventListener('resize', updateViewport)
      viewport?.removeEventListener('scroll', updateViewport)
      dialog.close()
      document.body.style.overflow = overflow
      if (returnFocusTo?.isConnected) returnFocusTo.focus({ preventScroll: true })
    }
  }, [returnFocusRef])

  function handleChange(event) {
    const { name, value } = event.target
    setValues((previous) => ({ ...previous, [name]: name === 'date' ? receiptDateFromIso(value) : value }))
    setErrors((previous) => ({ ...previous, [name]: '', form: '' }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    const validation = validateReceipt(values)
    setErrors(validation)
    const firstInvalid = Object.keys(validation)[0]
    if (firstInvalid) {
      dialogRef.current.querySelector(`[data-field-focus="${firstInvalid}"], [name="${firstInvalid}"]:not([type="hidden"])`)?.focus()
      return
    }
    setSubmitting(true)
    try {
      await onSave({ ...values, payer: values.payer.trim(), purpose: values.purpose.trim(), amount: String(Number(values.amount)) })
    } catch (cause) {
      setErrors({ form: cause.message })
    } finally {
      setSubmitting(false)
    }
  }

  function handleKeyDown(event) {
    if (event.key !== 'Tab') return
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), input:not([type="hidden"]):not(:disabled)')]
    const boundary = event.shiftKey ? controls[0] : controls.at(-1)
    if (document.activeElement === boundary) {
      event.preventDefault()
      ;(event.shiftKey ? controls.at(-1) : controls[0]).focus()
    }
  }

  const describedBy = (name) => (errors[name] ? `admin-receipt-${name}-error` : undefined)
  const error = (name) => errors[name] && <p id={`admin-receipt-${name}-error`} className="admin-receipt-error" role="alert">{errors[name]}</p>

  function field(name, label, placeholder, maxLength, inputMode) {
    return <div className="admin-receipt-field"><label htmlFor={`admin-receipt-${name}`}>{label}<span aria-hidden="true">*</span></label><input id={`admin-receipt-${name}`} name={name} required maxLength={maxLength} inputMode={inputMode} autoComplete="off" placeholder={placeholder} value={values[name]} disabled={submitting} onChange={handleChange} aria-invalid={Boolean(errors[name])} aria-describedby={describedBy(name)} />{error(name)}</div>
  }

  const isExpense = values.type === 'pengeluaran'
  const formNote = editing
    ? 'Perubahan hanya memperbarui dokumen kwitansi ini. Nomor kwitansi tetap sama dan saldo kas tidak berubah.'
    : apiMode
      ? 'Pembuatan kwitansi di menu ini hanya menerbitkan dokumen kwitansi bernomor dan tidak menambah atau mengubah saldo kas.'
      : 'Simpan hanya memperbarui pratinjau lokal. Draft belum tersimpan ke server dan akan hilang saat halaman dimuat ulang atau ditinggalkan.'

  return <dialog ref={dialogRef} className="admin-receipt-dialog" aria-labelledby="admin-receipt-form-title" aria-describedby="admin-receipt-form-note" onKeyDown={handleKeyDown} onCancel={(event) => { event.preventDefault(); if (!submitting) onClose() }}>
    <header><h2 id="admin-receipt-form-title">{editing ? `Ubah Kwitansi ${receipt.number}` : 'Buat Kwitansi'}</h2><button type="button" aria-label={editing ? 'Tutup ubah kwitansi' : 'Tutup buat kwitansi'} disabled={submitting} onClick={onClose}><X size={20} aria-hidden="true" /></button></header>
    <form noValidate onSubmit={handleSubmit} aria-busy={submitting}>
      <div className="admin-receipt-row">
        <div className="admin-receipt-field">
          <label htmlFor="admin-receipt-type">Jenis Kwitansi<span aria-hidden="true">*</span></label>
          <CustomSelect
            id="admin-receipt-type"
            name="type"
            required
            compact
            value={values.type || 'pemasukan'}
            placeholder="Pilih Jenis Kwitansi"
            disabled={submitting}
            ariaLabel="Jenis Kwitansi"
            ariaInvalid={Boolean(errors.type)}
            ariaDescribedBy={describedBy('type')}
            options={receiptTypes}
            onChange={(nextType) => {
              setValues((previous) => ({ ...previous, type: nextType }))
              setErrors((previous) => ({ ...previous, type: '', form: '' }))
            }}
          />
          {error('type')}
        </div>
        <div className="admin-receipt-field">
          <label htmlFor="admin-receipt-method">Metode Pembayaran<span aria-hidden="true">*</span></label>
          <CustomSelect
            id="admin-receipt-method"
            name="method"
            required
            compact
            value={values.method}
            placeholder="Pilih Metode"
            disabled={submitting}
            ariaLabel="Metode Pembayaran"
            ariaInvalid={Boolean(errors.method)}
            ariaDescribedBy={describedBy('method')}
            options={receiptMethods.map((method) => ({ value: method, label: method }))}
            onChange={(nextMethod) => {
              setValues((previous) => ({ ...previous, method: nextMethod }))
              setErrors((previous) => ({ ...previous, method: '', form: '' }))
            }}
          />
          {error('method')}
        </div>
      </div>
      <div className="admin-receipt-row">
        <div className="admin-receipt-field">
          <label htmlFor="admin-receipt-date">Tanggal<span aria-hidden="true">*</span></label>
          <CustomDatePicker
            id="admin-receipt-date"
            name="date"
            required
            compact
            value={receiptDateToIso(values.date)}
            disabled={submitting}
            ariaLabel="Tanggal kwitansi"
            ariaInvalid={Boolean(errors.date)}
            ariaDescribedBy={describedBy('date')}
            onChange={(nextIso) => {
              setValues((previous) => ({ ...previous, date: receiptDateFromIso(nextIso) }))
              setErrors((previous) => ({ ...previous, date: '', form: '' }))
            }}
          />
          {error('date')}
        </div>
        <div className="admin-receipt-field"><label htmlFor="admin-receipt-amount">Nominal<span aria-hidden="true">*</span></label><AdminRupiahInput id="admin-receipt-amount" name="amount" required value={values.amount} disabled={submitting} onChange={handleChange} aria-invalid={Boolean(errors.amount)} aria-describedby={describedBy('amount')} />{error('amount')}</div>
      </div>
      {field(
        'payer',
        isExpense ? 'Telah diserahkan kepada' : 'Telah terima dari',
        isExpense ? 'Contoh: Panitia Pembangunan / Toko Material' : 'Contoh: H. Ahmad Fauzi',
        receiptTextLimits.payer
      )}
      {field(
        'purpose',
        isExpense ? 'Untuk Keperluan' : 'Untuk Pembayaran',
        isExpense ? 'Contoh: Pencairan dana proposal kegiatan' : 'Contoh: Infaq pembangunan masjid',
        receiptTextLimits.purpose
      )}
      <p id="admin-receipt-form-note" className="admin-receipt-note">{formNote}</p>
      {error('form')}
      <footer><button type="button" disabled={submitting} onClick={onClose}>Batal</button><button type="submit" className="admin-receipt-confirm" disabled={submitting}>{submitting ? 'Menyimpan…' : editing ? 'Simpan Perubahan' : 'Simpan Kwitansi'}</button></footer>
    </form>
  </dialog>
}
