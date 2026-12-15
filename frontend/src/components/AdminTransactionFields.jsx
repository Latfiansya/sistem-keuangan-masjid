import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus } from 'lucide-react'
import AdminRupiahInput from './AdminRupiahInput.jsx'
import CustomDatePicker from './CustomDatePicker.jsx'
import CustomSelect from './CustomSelect.jsx'
import { adminCategoryColorStyle } from '../utils/adminCategoryColors.js'
import { receiptMethods } from '../utils/adminReceipt.js'
import { useFloatingPopover } from '../utils/useFloatingPopover.js'
import './AdminTransactionForm.css'

function DescriptionAutocomplete({
  inputAttributes,
  value,
  placeholder,
  presets = [],
  onSelect,
}) {
  const generatedId = useId()
  const listboxId = `admin-transaction-description-listbox-${generatedId}`
  const inputRef = useRef(null)
  const [menuMode, setMenuMode] = useState('closed') // 'closed' | 'filtered' | 'all'

  const trimmedQuery = String(value ?? '').trim().toLowerCase()
  const visiblePresets = useMemo(() => {
    if (!presets.length) return []
    if (menuMode === 'all' || !trimmedQuery) return presets
    return presets.filter((preset) => preset.label.toLowerCase().includes(trimmedQuery))
  }, [presets, menuMode, trimmedQuery])

  const effectiveOpen = menuMode !== 'closed' && visiblePresets.length > 0
  const close = useCallback(() => setMenuMode('closed'), [])

  const { triggerRef, popoverRef, style, portalTarget } = useFloatingPopover({
    open: effectiveOpen,
    onClose: close,
    estimatedHeight: Math.min(220, visiblePresets.length * 38 + 12),
    minWidth: 180,
    matchTriggerWidth: true,
  })

  function handleInputChange(event) {
    inputAttributes.onChange(event)
    if (presets.length > 0) setMenuMode('filtered')
  }

  function handleSelectPreset(label) {
    onSelect(label)
    close()
    inputRef.current?.focus({ preventScroll: true })
  }

  function handleToggleButton() {
    if (!presets.length) return
    if (effectiveOpen) {
      close()
    } else {
      setMenuMode('all')
      inputRef.current?.focus({ preventScroll: true })
    }
  }

  const popover = effectiveOpen && portalTarget ? createPortal(
    <ul
      ref={popoverRef}
      id={listboxId}
      role="listbox"
      aria-label="Saran uraian dari riwayat"
      className="custom-popover admin-transaction-suggest-menu"
      style={style || { visibility: 'hidden' }}
    >
      {visiblePresets.map((preset) => {
        const isCurrent = trimmedQuery === preset.label.toLowerCase()
        return (
          <li key={preset.label} role="presentation">
            <button
              type="button"
              role="option"
              aria-selected={isCurrent}
              className={`admin-transaction-suggest-option${isCurrent ? ' is-selected' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => handleSelectPreset(preset.label)}
            >
              <span>{preset.label}</span>
            </button>
          </li>
        )
      })}
    </ul>,
    portalTarget
  ) : null

  return (
    <div ref={triggerRef} className={`admin-transaction-combobox${presets.length ? ' has-presets' : ''}`}>
      <input
        {...inputAttributes}
        ref={inputRef}
        required
        autoComplete="off"
        maxLength={500}
        placeholder={placeholder}
        role={presets.length ? 'combobox' : undefined}
        aria-autocomplete={presets.length ? 'list' : undefined}
        aria-expanded={presets.length ? effectiveOpen : undefined}
        aria-controls={effectiveOpen ? listboxId : undefined}
        onFocus={() => {
          if (presets.length > 0) setMenuMode('filtered')
        }}
        onClick={() => {
          if (presets.length > 0) setMenuMode('filtered')
        }}
        onChange={handleInputChange}
        onKeyDown={(event) => {
          if (event.key === 'Tab') close()
        }}
      />
      {presets.length > 0 && (
        <button
          type="button"
          className="admin-transaction-combobox-toggle"
          aria-label="Tampilkan saran uraian"
          aria-expanded={effectiveOpen}
          aria-controls={effectiveOpen ? listboxId : undefined}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleToggleButton}
        >
          <ChevronDown size={15} className={effectiveOpen ? 'is-open' : undefined} aria-hidden="true" />
        </button>
      )}
      {popover}
    </div>
  )
}

export default function AdminTransactionFields({
  values,
  errors,
  categories,
  type,
  change,
  multilineDescription = false,
  allowCreateReceipt = false,
  quickDescriptions = [],
}) {
  const income = type === 'income'
  const label = income ? 'Pemasukan' : 'Pengeluaran'
  const [notesExpanded, setNotesExpanded] = useState(() => Boolean(String(values.notes ?? '').trim()))
  const showNotesInput = notesExpanded || Boolean(String(values.notes ?? '').trim()) || Boolean(errors.notes)

  const error = (name) => errors[name] && <p id={`admin-transaction-${name}-error`} className="admin-transaction-error" role="alert">{errors[name]}</p>
  const attributes = (name) => ({ id: `admin-transaction-${name}`, name, value: values[name], onChange: (event) => change(name, event.target.value), 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `admin-transaction-${name}-error` : undefined })
  const fieldLabel = (name, text, required = false) => <label htmlFor={`admin-transaction-${name}`}>{text}{required && <span aria-hidden="true">*</span>}</label>

  return <>
      <div className="admin-transaction-row">
        <div className="admin-transaction-field">
          {fieldLabel('amount', 'Nominal', true)}
          <AdminRupiahInput {...attributes('amount')} required />
          {error('amount')}
        </div>
        <div className="admin-transaction-field">
          {fieldLabel('date', 'Tanggal', true)}
          <CustomDatePicker
            id="admin-transaction-date"
            name="date"
            required
            compact
            value={values.date}
            ariaLabel="Tanggal Transaksi"
            ariaInvalid={Boolean(errors.date)}
            ariaDescribedBy={errors.date ? 'admin-transaction-date-error' : undefined}
            onChange={(nextDate) => change('date', nextDate)}
          />
          {error('date')}
        </div>
      </div>

      <div className="admin-transaction-field admin-transaction-field--category">
        <span id="admin-transaction-categoryId-label" className="admin-transaction-field-label">
          Kategori Dana<span aria-hidden="true">*</span>
        </span>
        <div
          id="admin-transaction-categoryId"
          className="admin-transaction-category-radios"
          role="radiogroup"
          aria-labelledby="admin-transaction-categoryId-label"
          aria-required="true"
          aria-invalid={Boolean(errors.categoryId)}
          aria-describedby={errors.categoryId ? 'admin-transaction-categoryId-error' : undefined}
        >
          {categories.map((category, index) => {
            const selected = values.categoryId === category.id
            const color = category.color || 'green'
            return (
              <label
                key={category.id}
                style={adminCategoryColorStyle(color)}
                className={`admin-transaction-radio${selected ? ' is-selected' : ''}`}
              >
                <input
                  type="radio"
                  name="categoryId"
                  value={category.id}
                  data-field-focus={index === 0 ? 'categoryId' : undefined}
                  checked={selected}
                  onChange={() => change('categoryId', category.id)}
                />
                <span className="admin-transaction-radio-dot" aria-hidden="true" />
                <span className="admin-transaction-radio-text">{category.label}</span>
              </label>
            )
          })}
        </div>
        {error('categoryId')}
      </div>

      <div className="admin-transaction-field">
        {fieldLabel('description', `Uraian ${label}`, true)}
        {multilineDescription
          ? <textarea {...attributes('description')} required rows={3} maxLength={500} />
          : (
            <DescriptionAutocomplete
              inputAttributes={attributes('description')}
              value={values.description}
              placeholder={income ? 'Contoh: Infaq Jumat' : 'Contoh: Pembelian perlengkapan masjid'}
              presets={quickDescriptions}
              onSelect={(nextLabel) => change('description', nextLabel)}
            />
          )}
        {error('description')}
      </div>

      {allowCreateReceipt && (
        <>
          <label className="admin-transaction-privacy">
            <input
              name="createReceipt"
              type="checkbox"
              checked={values.createReceipt === true}
              onChange={(event) => change('createReceipt', event.target.checked)}
            />
            Buat kwitansi
          </label>
          {values.createReceipt === true && (
            <div className="admin-transaction-receipt-box">
              <div className="admin-transaction-field">
                {fieldLabel('personName', income ? 'Telah terima dari' : 'Telah diserahkan kepada')}
                <input
                  {...attributes('personName')}
                  autoComplete="off"
                  maxLength={100}
                  placeholder={income ? 'Kosongkan untuk Hamba Allah' : 'Kosongkan untuk Penerima'}
                />
                {error('personName')}
              </div>
              <div className="admin-transaction-field">
                {fieldLabel('receiptPaymentMethod', 'Metode Pembayaran', true)}
                <CustomSelect
                  id="admin-transaction-receiptPaymentMethod"
                  name="receiptPaymentMethod"
                  required
                  compact
                  value={values.receiptPaymentMethod || 'Tunai'}
                  placeholder="Pilih Metode Pembayaran"
                  ariaLabel="Metode Pembayaran Kwitansi"
                  ariaInvalid={Boolean(errors.receiptPaymentMethod)}
                  ariaDescribedBy={errors.receiptPaymentMethod ? 'admin-transaction-receiptPaymentMethod-error' : undefined}
                  options={receiptMethods.map((method) => ({ value: method, label: method }))}
                  onChange={(nextMethod) => change('receiptPaymentMethod', nextMethod)}
                />
                {error('receiptPaymentMethod')}
              </div>
              <p className="admin-transaction-receipt-hint">
                {income
                  ? <>Bila dikosongkan, kwitansi otomatis diisi atas nama <strong>Hamba Allah</strong>.</>
                  : <>Bila dikosongkan, kwitansi otomatis diisi atas nama <strong>Penerima</strong>.</>}
              </p>
            </div>
          )}
        </>
      )}

      <div className="admin-transaction-field admin-transaction-field--notes">
        {showNotesInput ? (
          <>
            {fieldLabel('notes', 'Keterangan (Opsional)')}
            <textarea {...attributes('notes')} rows={2} maxLength={500} placeholder="Catatan internal opsional untuk admin" />
            {error('notes')}
          </>
        ) : (
          <button
            type="button"
            className="admin-transaction-notes-toggle"
            onClick={() => setNotesExpanded(true)}
          >
            <Plus size={14} aria-hidden="true" />
            Tambah keterangan (opsional)
          </button>
        )}
      </div>
  </>
}
