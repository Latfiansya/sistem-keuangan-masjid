import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router'
import { ArrowLeft, ArrowRight, ArrowRightLeft, CalendarDays, ShieldCheck, Trash2 } from 'lucide-react'
import { AdminTransferDialog } from '../components/AdminTransfer.jsx'
import { getAdminTransfers } from '../services/adminTransferService.js'
import { adminCategoryColorStyle } from '../utils/adminCategoryColors.js'
import { dataSource } from '../utils/env.js'
import { formatReportDate, formatRupiah } from '../utils/reportFormatters.js'
import './AdminFundsPage.css'
import './AdminTransactionPage.css'

export default function AdminTransferDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { dashboard, error: workspaceError, reloadWorkspace } = useOutletContext()
  const [transfers, setTransfers] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const deleteButtonRef = useRef(null)
  const backUrl = '/admin/kelola-dana'

  useEffect(() => {
    const controller = new AbortController()
    getAdminTransfers({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setLoadError('')
          setTransfers(data)
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError(cause.message)
      })
    return () => controller.abort()
  }, [id])

  async function handleDeleted() {
    await reloadWorkspace()
    setDeleting(false)
    navigate(backUrl, {
      replace: true,
      state: {
        message: dataSource === 'mock'
          ? 'Transfer dana dihapus dari sesi mock. Belum tersimpan ke server; snapshot saldo tetap.'
          : 'Transfer dana berhasil dihapus dari database dan saldo kategori diperbarui.',
      },
    })
  }

  if (workspaceError || loadError) {
    return (
      <div className="admin-transaction-page admin-transaction-page--transfer">
        <Link className="admin-transaction-back" to={backUrl}>
          <ArrowLeft size={16} aria-hidden="true" />
          Kembali ke Kelola Transaksi
        </Link>
        <p className="admin-dashboard-state" role="alert">{workspaceError || loadError}</p>
      </div>
    )
  }

  if (!dashboard || transfers === null) {
    return (
      <div className="admin-transaction-page admin-transaction-page--transfer">
        <Link className="admin-transaction-back" to={backUrl}>
          <ArrowLeft size={16} aria-hidden="true" />
          Kembali ke Kelola Transaksi
        </Link>
        <p className="admin-dashboard-state" role="status">Memuat detail transfer dana…</p>
      </div>
    )
  }

  const transfer = transfers.find((item) => String(item.id) === String(id))
  if (!transfer) {
    return (
      <div className="admin-transaction-page admin-transaction-page--transfer">
        <Link className="admin-transaction-back" to={backUrl}>
          <ArrowLeft size={16} aria-hidden="true" />
          Kembali ke Kelola Transaksi
        </Link>
        <section className="admin-panel admin-transaction-not-found">
          <h2>Transfer dana tidak ditemukan</h2>
          <p>Data transfer dana tidak ditemukan atau telah dihapus dari sistem.</p>
          <Link to={backUrl}>Kembali ke Kelola Transaksi</Link>
        </section>
      </div>
    )
  }

  const categories = dashboard.categories || []
  const fromCategory = categories.find((item) => item.id === transfer.fromCategoryId)
  const toCategory = categories.find((item) => item.id === transfer.toCategoryId)
  const fromLabel = transfer.fromCategoryLabel || fromCategory?.label || 'Kategori asal'
  const toLabel = transfer.toCategoryLabel || toCategory?.label || 'Kategori tujuan'

  return (
    <div className="admin-transaction-page admin-transaction-page--transfer">
      <Link className="admin-transaction-back" to={backUrl}>
        <ArrowLeft size={16} aria-hidden="true" />
        Kembali ke Kelola Transaksi
      </Link>

      <header className="admin-transaction-heading">
        <div>
          <h2>Detail Transfer Dana</h2>
          <p>Lihat informasi perpindahan saldo antar kategori sebelum menghapus data.</p>
        </div>
        <div className="admin-transaction-heading-actions admin-transfer-detail-actions">
          <button
            ref={deleteButtonRef}
            type="button"
            className="admin-transaction-danger"
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={15} aria-hidden="true" />
            Hapus
          </button>
        </div>
      </header>

      {dataSource === 'mock' && (
        <p className="admin-transaction-session-note" role="status">
          Simulasi sesi · Belum tersimpan ke server. Penghapusan transfer hanya memengaruhi daftar sesi mock.
        </p>
      )}

      <div className="admin-transaction-columns">
        <section className="admin-panel admin-transaction-information">
          <header>
            <h3>Informasi Transfer Dana</h3>
          </header>
          <div className="admin-transaction-information-body">
            <div>
              <p>Rute perpindahan dana</p>
              <div className="admin-transfer-detail-route">
                <span className="admin-transfer-detail-category" style={adminCategoryColorStyle(fromCategory?.color || 'green')}>
                  {fromLabel}
                </span>
                <ArrowRight size={16} aria-label="ke" className="admin-transfer-detail-arrow" />
                <span className="admin-transfer-detail-category" style={adminCategoryColorStyle(toCategory?.color || 'blue')}>
                  {toLabel}
                </span>
              </div>
            </div>

            <dl className="admin-transaction-meta">
              <div>
                <dt>Tanggal transfer</dt>
                <dd>
                  <CalendarDays size={15} aria-hidden="true" />
                  <time dateTime={transfer.date}>{formatReportDate(transfer.date)}</time>
                </dd>
              </div>
              <div className="admin-transaction-meta-category">
                <dt>Jenis mutasi</dt>
                <dd>Transfer Antar Kategori</dd>
              </div>
            </dl>

            <div>
              <p>Jumlah transfer</p>
              <strong className="admin-transaction-amount admin-transaction-money--transfer">
                {formatRupiah(transfer.amount)}
              </strong>
            </div>

            <dl className="admin-transaction-optional">
              <div>
                <dt>Uraian / Keterangan</dt>
                <dd>{transfer.note || 'Tidak ada keterangan tambahan.'}</dd>
              </div>
            </dl>
          </div>
        </section>

        <aside className="admin-transaction-summary">
          <section className="admin-transaction-summary-main">
            <ArrowRightLeft size={22} aria-hidden="true" />
            <h3>Transfer antar kategori</h3>
            <p>Perpindahan saldo dari {fromLabel} ke {toLabel}. Tidak dihitung sebagai pemasukan maupun pengeluaran kas masjid.</p>
          </section>
          <section className="admin-panel admin-transaction-summary-help">
            <ShieldCheck size={20} aria-hidden="true" />
            <h3>Kelola dengan hati-hati</h3>
            <p>Menghapus transfer akan mengembalikan saldo kategori asal dan mengurangi saldo kategori tujuan. Penghapusan memerlukan konfirmasi ketik <strong>HAPUS</strong>.</p>
            <p>Penghapusan otomatis ditolak bila saldo kategori tujuan sudah terpakai.</p>
          </section>
        </aside>
      </div>

      {deleting && (
        <AdminTransferDialog
          mode="delete"
          transfer={transfer}
          categories={categories}
          onDone={handleDeleted}
          onClose={() => setDeleting(false)}
          returnFocusRef={deleteButtonRef}
        />
      )}
    </div>
  )
}
