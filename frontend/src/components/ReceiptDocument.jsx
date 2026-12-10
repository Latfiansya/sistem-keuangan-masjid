import { Sparkles } from 'lucide-react'
import { DEFAULT_RECEIPT_LOGO_SRC } from '../services/adminReceiptExportService.js'
import { receiptAmountInWords } from '../utils/adminReceipt.js'
import { formatRupiah } from '../utils/reportFormatters.js'
import './ReceiptDocument.css'

export default function ReceiptDocument({ receipt, logoSrc = DEFAULT_RECEIPT_LOGO_SRC, onLogoError }) {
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
              <dt>{label}</dt>
              <span className="admin-receipt-colon" aria-hidden="true">:</span>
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
