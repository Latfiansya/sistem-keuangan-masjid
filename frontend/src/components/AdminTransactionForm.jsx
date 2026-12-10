import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import AdminTransactionFields from './AdminTransactionFields.jsx'
import { getLocalTransactionDate, validateAdminTransaction } from '../services/adminTransactionService.js'
import { getQuickDescriptionPresets } from '../utils/quickTransactionPresets.js'
import './AdminTransactionForm.css'

function createFormValues(initialValues) {
  return {
    date: initialValues?.date || getLocalTransactionDate(),
    categoryId: initialValues?.categoryId || '',
    description: initialValues?.description || '',
    amount: initialValues?.amount !== undefined && initialValues?.amount !== null ? String(initialValues.amount) : '',
    personName: initialValues?.personName || '',
    showDonorNamePublic: initialValues?.showDonorNamePublic === true,
    notes: initialValues?.notes || '',
    createReceipt: initialValues?.createReceipt === true,
    receiptPaymentMethod: initialValues?.receiptPaymentMethod || 'Tunai',
  }
}

export default function AdminTransactionForm({
  type,
  categories,
  transactions = [],
  initialValues = null,
  isDuplicate = false,
  onSave,
  onClose,
  returnFocusRef,
}) {
  const dialogRef = useRef(null)
  const [values, setValues] = useState(() => createFormValues(initialValues))
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const initTrackerRef = useRef({ type, initialValues })
  const income = type === 'income'
  const label = income ? 'Pemasukan' : 'Pengeluaran'

  // Reset form hanya saat `type` atau `initialValues` berubah (bukan saat `categories`/`transactions` diperbarui reloadWorkspace).
  useEffect(() => {
    if (initTrackerRef.current.type === type && initTrackerRef.current.initialValues === initialValues) {
      return
    }
    initTrackerRef.current = { type, initialValues }
    setValues(createFormValues(initialValues))
    setErrors({})
  }, [type, initialValues])

  const quickDescriptions = useMemo(
    () => getQuickDescriptionPresets(transactions, { type, categoryId: values.categoryId }),
    [transactions, type, values.categoryId]
  )

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef?.current
    const overflow = document.body.style.overflow
    const viewport = window.visualViewport
    function updateViewport() {
      dialog.style.setProperty('--transaction-viewport-height', `${viewport?.height ?? window.innerHeight}px`)
      dialog.style.setProperty('--transaction-viewport-top', `${viewport?.offsetTop ?? 0}px`)
    }
    updateViewport()
    viewport?.addEventListener('resize', updateViewport)
    viewport?.addEventListener('scroll', updateViewport)
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector('#admin-transaction-amount')?.focus()
    return () => {
      viewport?.removeEventListener('resize', updateViewport)
      viewport?.removeEventListener('scroll', updateViewport)
      dialog.close()
      document.body.style.overflow = overflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [returnFocusRef])

  function change(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }))
    setErrors((previous) => ({ ...previous, [name]: '', form: '' }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submitting) return
    const validation = validateAdminTransaction(values, categories, type)
    setErrors(validation)
    if (Object.keys(validation).length) {
      const firstInvalid = Object.keys(validation)[0]
      dialogRef.current.querySelector(`[data-field-focus="${firstInvalid}"], [name="${firstInvalid}"]:not([type="hidden"])`)?.focus()
      return
    }
    setSubmitting(true)
    try {
      await onSave(values, type)
    } catch (cause) {
      setErrors({ form: cause.message })
    } finally {
      setSubmitting(false)
    }
  }

  function trapFocus(event) {
    if (event.key !== 'Tab') return
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), input:not([type="hidden"]):not(:disabled), textarea:not(:disabled)')]
    if (document.activeElement === (event.shiftKey ? controls[0] : controls.at(-1))) {
      event.preventDefault()
      ;(event.shiftKey ? controls.at(-1) : controls[0]).focus()
    }
  }

  return <dialog ref={dialogRef} className={`admin-transaction-dialog admin-transaction-dialog--${type}`} aria-labelledby="admin-transaction-title" onCancel={(event) => { event.preventDefault(); if (!submitting) onClose() }} onKeyDown={trapFocus}>
    <header>
      <button type="button" disabled={submitting} onClick={onClose} aria-label={`Tutup tambah ${label.toLowerCase()}`}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <div>
        <h2 id="admin-transaction-title">Tambah {label}</h2>
        <p>{isDuplicate ? `Duplikat ${label.toLowerCase()} — tanggal hari ini (WIB), sesuaikan bila perlu` : `Catat ${label.toLowerCase()} dana masjid`}</p>
      </div>
    </header>
    <form noValidate onSubmit={submit} aria-busy={submitting}>
      <div className="admin-transaction-form-body">
        <AdminTransactionFields
          values={values}
          errors={errors}
          categories={categories}
          type={type}
          change={change}
          allowCreateReceipt
          quickDescriptions={quickDescriptions}
        />
        {errors.form && <p className="admin-transaction-error" role="alert">{errors.form}</p>}
      </div>
      <footer>
        <button type="button" className="admin-transaction-cancel" disabled={submitting} onClick={onClose}>Batal</button>
        <button type="submit" className="admin-transaction-save" disabled={submitting}>
          {submitting ? 'Menyimpan...' : 'Simpan'}
        </button>
      </footer>
    </form>
  </dialog>
}
