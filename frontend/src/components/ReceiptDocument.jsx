import { AlignLeft, Globe, MapPin, Sparkles } from 'lucide-react'
import { DEFAULT_RECEIPT_LOGO_SRC } from '../services/adminReceiptExportService.js'
import { receiptAmountInWords } from '../utils/adminReceipt.js'
import { formatReportNumber } from '../utils/reportFormatters.js'
import './ReceiptDocument.css'

const WAVE_PATHS = Array.from({ length: 11 }, (_, index) => {
  const offset = index * 14
  const yStart = 82 + offset * 1.1
  const yCtrl1 = 300 + offset * 0.9
  const yCtrl2 = 122 + offset * 1.05
  const yMid = 178 + offset * 1.05
  const yEnd = 290 + offset * 1.35
  return {
    id: index,
    d: `M -40 ${yStart} C 260 ${yCtrl1}, 460 ${yCtrl2}, 680 ${yMid} S 980 ${yEnd - 40}, 1140 ${yEnd}`,
    opacity: (0.068 - Math.abs(index - 5) * 0.0045).toFixed(4),
  }
})

function resolvePartySizeClass(text) {
  const length = String(text || '').trim().length
  if (length <= 22) return 'admin-receipt-party-name--xl'
  if (length <= 34) return 'admin-receipt-party-name--lg'
  if (length <= 48) return 'admin-receipt-party-name--md'
  return 'admin-receipt-party-name--sm'
}

function resolveAmountSizeClass(formatted) {
  const length = String(formatted || '').length
  if (length <= 10) return 'admin-receipt-amount-value--xl'
  if (length <= 13) return 'admin-receipt-amount-value--lg'
  return 'admin-receipt-amount-value--md'
}

export default function ReceiptDocument({ receipt, logoSrc = DEFAULT_RECEIPT_LOGO_SRC, onLogoError }) {
  const issued = Boolean(receipt?.number)
  const isExpense = receipt?.type === 'pengeluaran'
  const isCancelled = receipt?.status === 'Dibatalkan'
  const numericAmount = receipt ? Number(receipt.amount) : NaN
  const hasValidAmount = Number.isSafeInteger(numericAmount) && numericAmount >= 0 && numericAmount <= 999999999999
  const formattedAmount = hasValidAmount ? formatReportNumber(numericAmount) : '0'
  const amountWords = hasValidAmount ? receiptAmountInWords(numericAmount) : 'Belum diisi'
  const partyName = receipt?.payer || (isExpense ? 'Nama Penerima Dana' : 'Nama Pemberi Infaq')
  const purposeText = receipt?.purpose || (isExpense ? 'Keterangan pengeluaran' : 'Kategori Pembayaran')
  const methodText = receipt?.method || 'Pilih Metode Pembayaran'
  const receiptNumber = receipt?.number || 'Belum diterbitkan'
  const receiptDate = receipt?.date || 'dd/mm/yyyy'

  return (
    <article
      className={`admin-receipt-document${isCancelled ? ' admin-receipt-document--cancelled' : ''}`}
      aria-label={issued ? `Kwitansi ${receipt.number}` : 'Pratinjau draf kwitansi'}
    >
      <div className="admin-receipt-main">
        <svg
          className="admin-receipt-backdrop"
          viewBox="0 0 1104 410"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {WAVE_PATHS.map((wave) => (
            <path
              key={wave.id}
              d={wave.d}
              fill="none"
              stroke="#006B00"
              strokeOpacity={wave.opacity}
              strokeWidth="1.25"
            />
          ))}
        </svg>

        <div className="admin-receipt-content">
          <div className="admin-receipt-top">
            <div className="admin-receipt-left">
              <div className="admin-receipt-brand">
                <img
                  className="admin-receipt-logo"
                  src={logoSrc}
                  alt="Logo Masjid Al-Hidayah"
                  width="54"
                  height="77"
                  onError={onLogoError}
                />
                <div className="admin-receipt-wordmark">
                  <span>MASJID</span>
                  <span>AL-HIDAYAH</span>
                </div>
              </div>

              <div className="admin-receipt-amount-box">
                <span className="admin-receipt-amount-label">UANG SEJUMLAH</span>
                <p className={`admin-receipt-amount-value ${resolveAmountSizeClass(formattedAmount)}`}>
                  <span className="admin-receipt-currency">Rp</span>{' '}
                  <span className="admin-receipt-digits">{formattedAmount}</span>
                </p>
              </div>
            </div>

            <div className="admin-receipt-right">
              <div className="admin-receipt-badges">
                {isCancelled && (
                  <span className="admin-receipt-status-badge admin-receipt-status-badge--cancelled">
                    DIBATALKAN
                  </span>
                )}
                {!issued && !isCancelled && (
                  <span className="admin-receipt-status-badge admin-receipt-status-badge--draft">
                    DRAF
                  </span>
                )}
                <span className={`admin-receipt-kind-badge admin-receipt-kind-badge--${isExpense ? 'expense' : 'income'}`}>
                  {isExpense ? 'KWITANSI PENGELUARAN' : 'KWITANSI PEMASUKAN'}
                </span>
              </div>
              <span className="admin-receipt-party-label">
                {isExpense ? 'TELAH DISERAHKAN KEPADA' : 'TELAH TERIMA DARI'}
              </span>
              <p className={`admin-receipt-party-name ${resolvePartySizeClass(partyName)}`}>
                {partyName}
              </p>
            </div>
          </div>

          <dl className="admin-receipt-info-band">
            <div>
              <dt>NO</dt>
              <dd>{receiptNumber}</dd>
            </div>
            <div>
              <dt>{isExpense ? 'UNTUK KEPERLUAN' : 'UNTUK PEMBAYARAN'}</dt>
              <dd className="admin-receipt-purpose-value">{purposeText}</dd>
            </div>
            <div>
              <dt>METODE PEMBAYARAN</dt>
              <dd>{methodText}</dd>
            </div>
          </dl>

          <div className="admin-receipt-meta-band">
            <p className="admin-receipt-meta-item admin-receipt-meta-words">
              <AlignLeft size={16} strokeWidth={2.1} aria-hidden="true" />
              <span>
                <span className="admin-receipt-meta-label">Terbilang:</span>{' '}
                <strong>{amountWords}</strong>
              </span>
            </p>
            <p className="admin-receipt-meta-item admin-receipt-meta-date">
              <MapPin size={16} strokeWidth={2.1} aria-hidden="true" />
              <span>
                <strong className="admin-receipt-meta-green">Yogyakarta,</strong> {receiptDate}
              </span>
            </p>
            <p className="admin-receipt-meta-item admin-receipt-meta-digital">
              <Sparkles size={17} strokeWidth={2} aria-hidden="true" />
              <span>
                Diterbitkan secara digital oleh
                <br />
                Masjid Al-Hidayah
              </span>
            </p>
          </div>

          <footer className="admin-receipt-footer">
            <Globe size={11} strokeWidth={2} aria-hidden="true" />
            <span>masjidalhidayahsorolaten.my.id</span>
          </footer>
        </div>
      </div>

      <aside className="admin-receipt-strip" aria-hidden="true">
        <h3 className="admin-receipt-strip-text">KWITANSI</h3>
      </aside>
    </article>
  )
}
