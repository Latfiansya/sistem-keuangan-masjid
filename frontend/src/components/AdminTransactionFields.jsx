import AdminRupiahInput from './AdminRupiahInput.jsx'
import CustomDatePicker from './CustomDatePicker.jsx'
import CustomSelect from './CustomSelect.jsx'
import { receiptMethods } from '../utils/adminReceipt.js'
import { dataSource } from '../utils/env.js'

export default function AdminTransactionFields({ values, errors, categories, type, change, multilineDescription = false, allowCreateReceipt = false }) {
  const income = type === 'income'
  const label = income ? 'Pemasukan' : 'Pengeluaran'
  const error = (name) => errors[name] && <p id={`admin-transaction-${name}-error`} className="admin-transaction-error" role="alert">{errors[name]}</p>
  const attributes = (name) => ({ id: `admin-transaction-${name}`, name, value: values[name], onChange: (event) => change(name, event.target.value), 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `admin-transaction-${name}-error` : undefined })
  const fieldLabel = (name, text, required = false) => <label htmlFor={`admin-transaction-${name}`}>{text}{required && <span aria-hidden="true">*</span>}</label>

  return <>
      <div className="admin-transaction-field">
        {fieldLabel('date', 'Tanggal Transaksi', true)}
        <CustomDatePicker
          id="admin-transaction-date"
          name="date"
          required
          value={values.date}
          ariaLabel="Tanggal Transaksi"
          ariaInvalid={Boolean(errors.date)}
          ariaDescribedBy={errors.date ? 'admin-transaction-date-error' : undefined}
          onChange={(nextDate) => change('date', nextDate)}
        />
        {error('date')}
      </div>
      <div className="admin-transaction-field">
        {fieldLabel('categoryId', 'Kategori Dana', true)}
        <CustomSelect
          id="admin-transaction-categoryId"
          name="categoryId"
          required
          value={values.categoryId}
          placeholder="Pilih Kategori Dana"
          ariaLabel="Kategori Dana"
          ariaInvalid={Boolean(errors.categoryId)}
          ariaDescribedBy={errors.categoryId ? 'admin-transaction-categoryId-error' : undefined}
          options={categories.map((category) => ({ value: category.id, label: category.label }))}
          onChange={(nextCategory) => change('categoryId', nextCategory)}
        />
        {error('categoryId')}
      </div>
      <div className="admin-transaction-field">{fieldLabel('description', `Uraian ${label}`, true)}{multilineDescription ? <textarea {...attributes('description')} required rows={4} maxLength={500} /> : <input {...attributes('description')} required autoComplete="off" maxLength={500} placeholder={income ? 'Contoh: Infaq Jumat' : 'Contoh: Pembelian perlengkapan masjid'} />}{error('description')}</div>
      <div className="admin-transaction-field">{fieldLabel('amount', 'Nominal', true)}<AdminRupiahInput {...attributes('amount')} required />{error('amount')}</div>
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
      {/* Input Keterangan disembunyikan sementara di mode API hingga addendum kolom keu_masjid.t_transaksi.keterangan selesai dimigrasi tim DB. */}
      {dataSource === 'mock' && (
        <div className="admin-transaction-field">{fieldLabel('notes', 'Keterangan')}<textarea {...attributes('notes')} rows={3} maxLength={500} />{error('notes')}</div>
      )}
  </>
}
