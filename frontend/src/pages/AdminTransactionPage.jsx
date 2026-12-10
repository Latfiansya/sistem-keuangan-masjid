import { useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, CalendarDays, ChevronRight, Copy, Info, Pencil, Save, ShieldCheck, Trash2 } from 'lucide-react'
import AdminTransactionFields from '../components/AdminTransactionFields.jsx'
import AdminTransactionDeleteDialog from '../components/AdminTransactionDeleteDialog.jsx'
import AdminTransactionForm from '../components/AdminTransactionForm.jsx'
import { getActiveAdminTransactions } from '../services/adminTransactionData.js'
import { validateAdminTransaction } from '../services/adminTransactionService.js'
import { adminCategoryColorStyle } from '../utils/adminCategoryColors.js'
import { dataSource } from '../utils/env.js'
import { buildDuplicateTransactionValues } from '../utils/quickTransactionPresets.js'
import { formatReportDate, formatRupiah } from '../utils/reportFormatters.js'
import './AdminFundsPage.css'
import './AdminTransactionPage.css'

function TransactionContent({ transaction, dashboard, edit, addTransaction, editTransaction, deleteTransaction, reportView, setReportView }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const [values, setValues] = useState(() => ({ ...transaction, amount: String(transaction.amount), personName: transaction.personName || '', notes: transaction.notes || '', showDonorNamePublic: transaction.showDonorNamePublic === true }))
  const [errors, setErrors] = useState({})
  const [deleting, setDeleting] = useState(false)
  const [duplicateDraft, setDuplicateDraft] = useState(null)
  const [duplicateMessage, setDuplicateMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const deleteButton = useRef(null)
  const duplicateButton = useRef(null)
  const activeTransactions = useMemo(() => getActiveAdminTransactions(dashboard), [dashboard])
  const income = transaction.type === 'income'
  const kind = income ? 'Kas Masuk' : 'Kas Keluar'
  const category = dashboard.categories.find((item) => item.id === transaction.categoryId)
  const detailUrl = `/admin/laporan/transaksi/${encodeURIComponent(transaction.id)}`
  const backUrl = '/admin/laporan#transaksi'
  const Icon = income ? ArrowDownLeft : ArrowUpRight

  function prepareReturn() {
    setReportView({ ...reportView, tabId: transaction.type })
  }

  function change(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }))
    setErrors((previous) => ({ ...previous, [name]: '', form: '' }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submitting) return
    const validation = validateAdminTransaction(values, dashboard.categories, transaction.type)
    setErrors(validation)
    if (Object.keys(validation).length) {
      const firstInvalid = Object.keys(validation)[0]
      event.currentTarget.querySelector(`[data-field-focus="${firstInvalid}"], [name="${firstInvalid}"]:not([type="hidden"])`)?.focus()
      return
    }
    setSubmitting(true)
    try {
      await editTransaction(transaction.id, values, transaction.type)
      navigate(detailUrl, {
        replace: true,
        state: {
          message: dataSource === 'mock'
            ? 'Perubahan simulasi sesi diterapkan. Belum tersimpan ke server.'
            : 'Perubahan transaksi berhasil disimpan ke database.',
        },
      })
    } catch (cause) {
      setErrors({ form: cause.message })
    } finally {
      setSubmitting(false)
    }
  }

  async function saveDuplicate(formValues, type) {
    if (typeof addTransaction !== 'function') return
    const created = await addTransaction(formValues, type)
    setDuplicateDraft(null)
    const label = type === 'income' ? 'Pemasukan' : 'Pengeluaran'
    setDuplicateMessage(
      dataSource === 'mock'
        ? `${label} hasil duplikat ditambahkan ke simulasi sesi.`
        : created?.receipt?.number
          ? `${label} baru hasil duplikat berhasil disimpan dan Kwitansi No. ${created.receipt.number} telah diterbitkan.`
          : `${label} baru hasil duplikat berhasil disimpan ke database.`
    )
  }

  async function remove() {
    await deleteTransaction(transaction.id)
    prepareReturn()
    navigate(backUrl, {
      replace: true,
      state: {
        message: dataSource === 'mock'
          ? 'Transaksi dihapus dari simulasi sesi. Data asli dan snapshot tetap utuh.'
          : 'Transaksi berhasil dihapus dari database.',
      },
    })
  }

  return <div className={`admin-transaction-page admin-transaction-page--${transaction.type}`}>
    <nav className="admin-transaction-breadcrumb" aria-label="Breadcrumb"><Link to="/admin/laporan">Laporan</Link><ChevronRight size={15} aria-hidden="true" /><Link to={backUrl} onClick={prepareReturn}>{kind}</Link><ChevronRight size={15} aria-hidden="true" />{edit ? <><Link to={detailUrl}>Detail Transaksi</Link><ChevronRight size={15} aria-hidden="true" /><span aria-current="page">Ubah Transaksi</span></> : <span aria-current="page">Detail Transaksi</span>}</nav>
    <Link className="admin-transaction-back" to={edit ? detailUrl : backUrl} onClick={edit ? undefined : prepareReturn}><ArrowLeft size={18} aria-hidden="true" />Kembali ke {edit ? 'Detail Transaksi' : kind}</Link>
    <header className="admin-transaction-heading"><div><h2>{edit ? 'Ubah' : 'Detail'} Transaksi</h2><p>{edit ? 'Perbarui informasi transaksi. Pastikan data sudah sesuai sebelum disimpan.' : `Lihat informasi ${kind.toLowerCase()} sebelum mengubah atau menghapus data.`}</p></div>{!edit && <div className="admin-transaction-heading-actions"><button ref={duplicateButton} type="button" className="admin-transaction-secondary" title="Duplikat (catat lagi transaksi serupa)" onClick={() => { setDuplicateMessage(''); setDuplicateDraft(buildDuplicateTransactionValues(transaction)) }}><Copy size={17} aria-hidden="true" />Duplikat</button><button ref={deleteButton} type="button" className="admin-transaction-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden="true" />Hapus</button><Link className="admin-transaction-primary" to={`${detailUrl}/edit`}><Pencil size={18} aria-hidden="true" />Ubah Transaksi</Link></div>}</header>
    {(duplicateMessage || state?.message || dataSource === 'mock') && <p className="admin-transaction-session-note" role="status">{(duplicateMessage || state?.message) && <>{duplicateMessage || state?.message}{dataSource === 'mock' ? ' ' : ''}</>}{dataSource === 'mock' ? 'Simulasi sesi · Belum tersimpan ke server. Ubah/hapus memengaruhi data aktif dan total simulasi; snapshot saldo Dashboard tetap. Ekspor laporan memakai data aktif.' : ''}</p>}
    <div className="admin-transaction-columns">
      <section className="admin-panel admin-transaction-information">
        <header><h3>Informasi {kind}</h3><span className={`admin-type-badge${income ? '' : ' admin-type-badge--expense'}`}>{income ? 'Masuk' : 'Keluar'}</span></header>
        {edit ? <form className="admin-transaction-edit-form" noValidate onSubmit={submit} aria-busy={submitting}><p>Kolom bertanda * wajib diisi.</p><div className="admin-transaction-edit-fields"><AdminTransactionFields values={values} errors={errors} categories={dashboard.categories} type={transaction.type} change={change} multilineDescription /></div>{errors.form && <p className="admin-transaction-error" role="alert">{errors.form}</p>}<footer><Link to={detailUrl}>Batal</Link><button type="submit" className="admin-transaction-primary" disabled={submitting}><Save size={18} aria-hidden="true" />{submitting ? 'Menyimpan…' : 'Simpan Perubahan'}</button></footer></form> : <div className="admin-transaction-information-body">
          <div><p>Uraian transaksi</p><h3>{transaction.description}</h3></div>
          <dl><div><dt>Tanggal transaksi</dt><dd><CalendarDays size={18} aria-hidden="true" /><time dateTime={transaction.date}>{formatReportDate(transaction.date)}</time></dd></div><div><dt>Kategori dana</dt><dd><span className="admin-category-badge" style={adminCategoryColorStyle(category?.color || 'green')}>{category?.label || 'Kategori'}</span></dd></div></dl>
          <div><p>Jumlah {income ? 'pemasukan' : 'pengeluaran'}</p><strong className={`admin-transaction-amount admin-transaction-money--${transaction.type}`}>{formatRupiah(transaction.amount)}</strong></div>
          {transaction.notes && <dl className="admin-transaction-optional"><div><dt>Keterangan</dt><dd>{transaction.notes}</dd></div></dl>}
        </div>}
      </section>
      <aside className="admin-transaction-summary"><section className="admin-transaction-summary-main">{edit ? <><small>TRANSAKSI YANG DIUBAH</small><h3>{transaction.description}</h3><p>{formatReportDate(transaction.date)} · {category?.label || 'Kategori'}</p><strong>{formatRupiah(transaction.amount)}</strong></> : <><Icon size={26} aria-hidden="true" /><h3>{income ? 'Pemasukan' : 'Pengeluaran'} dana masjid</h3><p>Transaksi {kind.toLowerCase()} pada kategori {category?.label || 'Kategori'}.</p></>}</section><section className="admin-panel admin-transaction-summary-help">{edit ? <Info size={22} aria-hidden="true" /> : <ShieldCheck size={22} aria-hidden="true" />}<h3>{edit ? 'Periksa kembali data' : 'Kelola dengan hati-hati'}</h3><p>{edit ? 'Perubahan nominal, tanggal, dan kategori akan menghitung ulang total.' : 'Gunakan Ubah Transaksi untuk memperbaiki tanggal, kategori, uraian, atau jumlah.'}</p><p>{edit ? 'Pilih Batal untuk kembali tanpa menyimpan perubahan.' : 'Penghapusan memerlukan konfirmasi HAPUS.'}</p></section></aside>
    </div>
    {deleting && <AdminTransactionDeleteDialog transaction={transaction} category={category} onClose={() => setDeleting(false)} onDelete={remove} returnFocusRef={deleteButton} />}
    {duplicateDraft && (
      <AdminTransactionForm
        type={transaction.type}
        categories={dashboard.categories}
        transactions={activeTransactions}
        initialValues={duplicateDraft}
        isDuplicate
        onSave={saveDuplicate}
        onClose={() => setDuplicateDraft(null)}
        returnFocusRef={duplicateButton}
      />
    )}
  </div>
}

export default function AdminTransactionPage({ edit = false }) {
  const context = useOutletContext()
  const { id } = useParams()
  if (context.error || !context.dashboard) return <p className="admin-dashboard-state" role={context.error ? 'alert' : 'status'}>{context.error || 'Memuat transaksi admin…'}</p>
  const transaction = getActiveAdminTransactions(context.dashboard).find((item) => item.id === id)
  if (!transaction) return <section className="admin-panel admin-transaction-not-found"><h2>Transaksi tidak ditemukan</h2><p>Transaksi tidak ditemukan atau telah dihapus dari sistem.</p><Link to="/admin/laporan#transaksi">Kembali ke Laporan</Link></section>
  return <TransactionContent key={`${id}-${edit}`} {...context} transaction={transaction} edit={edit} />
}
