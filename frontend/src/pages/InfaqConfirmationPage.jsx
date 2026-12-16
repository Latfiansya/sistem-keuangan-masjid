import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Copy,
  ExternalLink,
  HandHeart,
  Info,
  MessageCircle,
  Send,
  ShieldCheck,
} from 'lucide-react'
import AdminRupiahInput from '../components/AdminRupiahInput.jsx'
import CustomSelect from '../components/CustomSelect.jsx'
import {
  getTodayWibDisplayDate,
  INFAQ_PAYMENT_METHODS,
  submitPublicInfaqConfirmation,
  validatePublicInfaqForm,
} from '../services/infaqConfirmationService.js'
import { formatRupiah } from '../utils/reportFormatters.js'
import './InfaqConfirmationPage.css'

const INITIAL_FORM = {
  donorName: '',
  isAnonymous: false,
  whatsappNumber: '',
  amount: '',
  paymentMethod: 'Transfer Bank',
  note: '',
  website: '',
}

export function InfaqConfirmationSuccess({ result, copied, onCopy, onReset }) {
  const [previewOpen, setPreviewOpen] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches
  )

  return (
    <section className="infaq-confirm-card infaq-confirm-success" aria-live="polite">
      <div className="infaq-confirm-success-head">
        <span className="infaq-confirm-success-icon" aria-hidden="true">
          <CheckCircle2 size={24} />
        </span>
        <div>
          <p className="infaq-confirm-eyebrow">KONFIRMASI TERCATAT</p>
          <h2>Terima kasih atas infaq Anda</h2>
          <p>Data konfirmasi Anda telah tersimpan dengan kode referensi berikut.</p>
        </div>
      </div>

      <div className="infaq-confirm-ref-box">
        <span>Kode Referensi</span>
        <strong>{result.kodeReferensi}</strong>
      </div>

      <dl className="infaq-confirm-summary">
        <div>
          <dt>Nama Pemberi Infaq</dt>
          <dd>{result.donorName}</dd>
        </div>
        <div>
          <dt>Nominal</dt>
          <dd className="infaq-confirm-summary-amount">{formatRupiah(result.claimedAmount)}</dd>
        </div>
        <div>
          <dt>Nomor WhatsApp</dt>
          <dd className="infaq-confirm-summary-num">{result.whatsappNumber || '-'}</dd>
        </div>
        <div>
          <dt>Tanggal</dt>
          <dd>{result.dateDisplay}</dd>
        </div>
        <div className="infaq-confirm-summary-full">
          <dt>Metode Pembayaran</dt>
          <dd>{result.paymentMethod}</dd>
        </div>
        {result.note && (
          <div className="infaq-confirm-summary-full">
            <dt>Catatan</dt>
            <dd>{result.note}</dd>
          </div>
        )}
      </dl>

      <aside className="infaq-confirm-proof-reminder">
        <ShieldCheck size={18} aria-hidden="true" />
        <div>
          <strong>Langkah terakhir: kirim bukti transfer / QRIS di WhatsApp</strong>
          <p>
            Jika tab WhatsApp tidak terbuka otomatis, klik tombol <strong>Buka WhatsApp Pengurus</strong> di bawah ini, lalu lampirkan foto/tangkapan layar bukti pembayaran Anda pada chat tersebut.
          </p>
        </div>
      </aside>

      <div className="infaq-confirm-success-actions">
        {result.whatsappUrl && (
          <a
            className="infaq-confirm-primary-btn"
            href={result.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={16} aria-hidden="true" />
            Buka WhatsApp Pengurus
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
        <button
          type="button"
          className="infaq-confirm-secondary-btn"
          onClick={onCopy}
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? 'Pesan Tersalin' : 'Salin Pesan'}
        </button>
      </div>

      <details
        className="infaq-confirm-preview"
        open={previewOpen}
        onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
      >
        <summary>
          <span>Isi Pesan WhatsApp</span>
          <span className="infaq-confirm-preview-toggle">
            {previewOpen ? 'Sembunyikan' : 'Lihat'}
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </summary>
        <pre>{result.whatsappMessage}</pre>
      </details>

      <div className="infaq-confirm-success-footer">
        <button type="button" className="infaq-confirm-text-btn" onClick={onReset}>
          Kirim Konfirmasi Infaq Lainnya
        </button>
        <Link to="/kontak" className="infaq-confirm-text-btn">
          Kembali ke Halaman Kontak
        </Link>
      </div>
    </section>
  )
}

export default function InfaqConfirmationPage() {
  const { content, error: contentError } = useOutletContext()
  const [values, setValues] = useState(INITIAL_FORM)
  const [rememberedName, setRememberedName] = useState('')
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState(null)
  const [copied, setCopied] = useState(false)
  const todayDisplay = getTodayWibDisplayDate()

  useEffect(() => {
    document.title = 'Konfirmasi Infaq — Masjid Al-Hidayah'
  }, [])

  const donation = content?.contact?.donation
  const whatsappDisabled = Boolean(content && donation && donation.whatsappEnabled === false)
  const missingTargetPhone = Boolean(
    content && donation && donation.whatsappEnabled === true && !String(donation.contactWhatsapp ?? '').trim()
  )

  function updateField(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }))
    setErrors((previous) => ({ ...previous, [name]: '' }))
    setSubmitError('')
  }

  function toggleAnonymous(checked) {
    if (checked) {
      setRememberedName(values.donorName)
      setValues((previous) => ({ ...previous, isAnonymous: true, donorName: 'Hamba Allah' }))
    } else {
      setValues((previous) => ({ ...previous, isAnonymous: false, donorName: rememberedName }))
    }
    setErrors((previous) => ({ ...previous, donorName: '' }))
    setSubmitError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    const validation = validatePublicInfaqForm(values)
    setErrors(validation)
    if (Object.keys(validation).length) {
      const firstField = Object.keys(validation)[0]
      event.currentTarget
        .querySelector(`[data-field-focus="${firstField}"], [name="${firstField}"]:not([type="hidden"])`)
        ?.focus()
      return
    }

    // Pre-open tab sinkron tanpa flag 'noopener' agar lolos popup blocker sebelum request async selesai.
    const waWindow = typeof window !== 'undefined' ? window.open('', '_blank') : null
    setSubmitting(true)
    setSubmitError('')
    try {
      const response = await submitPublicInfaqConfirmation(values)
      setResult(response)
      setCopied(false)
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
      if (waWindow && !waWindow.closed) {
        if (response?.whatsappUrl) {
          waWindow.opener = null
          waWindow.location.href = response.whatsappUrl
        } else {
          waWindow.close()
        }
      }
    } catch (cause) {
      if (waWindow && !waWindow.closed) {
        waWindow.close()
      }
      setSubmitError(cause.message || 'Gagal mengirim konfirmasi infaq. Silakan coba lagi.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCopyMessage() {
    if (!result?.whatsappMessage) return
    try {
      await navigator.clipboard.writeText(result.whatsappMessage)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  function handleResetForm() {
    setResult(null)
    setValues(INITIAL_FORM)
    setRememberedName('')
    setErrors({})
    setSubmitError('')
    setCopied(false)
  }

  return (
    <div className="infaq-confirm-page">
      <div className="page-container infaq-confirm-container">
        <Link className="infaq-confirm-back" to="/kontak">
          <ArrowLeft size={16} aria-hidden="true" />
          Kembali ke Kontak
        </Link>

        <header className="contact-header infaq-confirm-header">
          <span className="contact-badge">
            <HandHeart aria-hidden="true" />
            KONFIRMASI INFAQ
          </span>
          <h1>Konfirmasi <em>Infaq</em></h1>
          <p>
            Lengkapi data singkat di bawah ini agar infaq Anda tercatat rapi di sistem pengurus takmir, lalu lanjutkan pengiriman bukti transfer/QRIS melalui WhatsApp.
          </p>
        </header>

        {contentError && (
          <p className="infaq-confirm-alert infaq-confirm-alert--error" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            {contentError}
          </p>
        )}

        {whatsappDisabled || missingTargetPhone ? (
          <section className="infaq-confirm-card infaq-confirm-disabled" aria-live="polite">
            <span className="infaq-confirm-disabled-icon" aria-hidden="true">
              <Info size={26} />
            </span>
            <h2>Layanan konfirmasi infaq sedang tidak aktif</h2>
            <p>
              {whatsappDisabled
                ? 'Pengurus takmir saat ini menonaktifkan formulir konfirmasi infaq melalui WhatsApp. Silakan hubungi pengurus secara langsung melalui informasi pada halaman Kontak.'
                : 'Nomor WhatsApp pengurus masjid belum dikonfigurasi. Silakan cek informasi kontak pada halaman Kontak.'}
            </p>
            <Link className="infaq-confirm-primary-btn" to="/kontak">
              Lihat Halaman Kontak
            </Link>
          </section>
        ) : result ? (
          <InfaqConfirmationSuccess
            key={result.kodeReferensi}
            result={result}
            copied={copied}
            onCopy={handleCopyMessage}
            onReset={handleResetForm}
          />
        ) : (
          <div className="infaq-confirm-grid">
            <section className="infaq-confirm-card">
              <h2>Formulir Konfirmasi Infaq</h2>
              <p className="infaq-confirm-card-subtitle">
                Kolom bertanda <span aria-hidden="true">*</span> wajib diisi. Tanggal otomatis tercatat sesuai waktu hari ini (WIB).
              </p>

              <form className="infaq-confirm-form" noValidate onSubmit={handleSubmit} aria-busy={submitting}>
                <div className="infaq-confirm-field">
                  <label htmlFor="infaq-donor-name">
                    Nama Pemberi Infaq<span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="infaq-donor-name"
                    name="donorName"
                    type="text"
                    maxLength={120}
                    autoComplete="name"
                    value={values.isAnonymous ? 'Hamba Allah' : values.donorName}
                    disabled={submitting || values.isAnonymous}
                    placeholder="Contoh: Ahmad Fauzi"
                    aria-invalid={Boolean(errors.donorName)}
                    aria-describedby={errors.donorName ? 'infaq-donor-name-error' : undefined}
                    onChange={(event) => updateField('donorName', event.target.value)}
                  />
                  <label className="infaq-confirm-checkbox">
                    <input
                      type="checkbox"
                      name="isAnonymous"
                      checked={values.isAnonymous}
                      disabled={submitting}
                      onChange={(event) => toggleAnonymous(event.target.checked)}
                    />
                    <span>Tampilkan sebagai <strong>Hamba Allah</strong></span>
                  </label>
                  {errors.donorName && (
                    <p id="infaq-donor-name-error" className="infaq-confirm-error" role="alert">
                      {errors.donorName}
                    </p>
                  )}
                </div>

                <div className="infaq-confirm-field">
                  <label htmlFor="infaq-whatsapp">
                    Nomor WhatsApp Aktif<span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="infaq-whatsapp"
                    name="whatsappNumber"
                    type="tel"
                    inputMode="tel"
                    maxLength={25}
                    autoComplete="tel"
                    value={values.whatsappNumber}
                    disabled={submitting}
                    placeholder="Contoh: 081234567890"
                    aria-invalid={Boolean(errors.whatsappNumber)}
                    aria-describedby={[
                      'infaq-whatsapp-help',
                      errors.whatsappNumber && 'infaq-whatsapp-error',
                    ].filter(Boolean).join(' ')}
                    onChange={(event) => updateField('whatsappNumber', event.target.value)}
                  />
                  <p id="infaq-whatsapp-help" className="infaq-confirm-help">
                    Digunakan pengurus takmir untuk mengirimkan balasan status verifikasi infaq Anda.
                  </p>
                  {errors.whatsappNumber && (
                    <p id="infaq-whatsapp-error" className="infaq-confirm-error" role="alert">
                      {errors.whatsappNumber}
                    </p>
                  )}
                </div>

                <div className="infaq-confirm-row">
                  <div className="infaq-confirm-field">
                    <label htmlFor="infaq-amount">
                      Nominal Infaq<span aria-hidden="true">*</span>
                    </label>
                    <AdminRupiahInput
                      id="infaq-amount"
                      name="amount"
                      value={values.amount}
                      required
                      disabled={submitting}
                      aria-invalid={Boolean(errors.amount)}
                      aria-describedby={errors.amount ? 'infaq-amount-error' : undefined}
                      onChange={(event) => updateField('amount', event.target.value)}
                    />
                    {errors.amount && (
                      <p id="infaq-amount-error" className="infaq-confirm-error" role="alert">
                        {errors.amount}
                      </p>
                    )}
                  </div>

                  <div className="infaq-confirm-field">
                    <label htmlFor="infaq-payment-method">
                      Metode Pembayaran<span aria-hidden="true">*</span>
                    </label>
                    <CustomSelect
                      id="infaq-payment-method"
                      name="paymentMethod"
                      required
                      disabled={submitting}
                      value={values.paymentMethod}
                      ariaLabel="Metode Pembayaran Infaq"
                      ariaInvalid={Boolean(errors.paymentMethod)}
                      ariaDescribedBy={errors.paymentMethod ? 'infaq-payment-method-error' : undefined}
                      options={INFAQ_PAYMENT_METHODS.map((method) => ({ value: method, label: method }))}
                      onChange={(nextMethod) => updateField('paymentMethod', nextMethod)}
                    />
                    {errors.paymentMethod && (
                      <p id="infaq-payment-method-error" className="infaq-confirm-error" role="alert">
                        {errors.paymentMethod}
                      </p>
                    )}
                  </div>
                </div>

                <div className="infaq-confirm-date-info">
                  <CalendarDays size={16} aria-hidden="true" />
                  <span>
                    Tanggal konfirmasi otomatis: <strong>{todayDisplay} (WIB)</strong>
                  </span>
                </div>

                <div className="infaq-confirm-field">
                  <label htmlFor="infaq-note">Catatan (Opsional)</label>
                  <textarea
                    id="infaq-note"
                    name="note"
                    rows={3}
                    maxLength={300}
                    disabled={submitting}
                    value={values.note}
                    placeholder="Contoh: Infaq pembangunan masjid / doa khusus (opsional)"
                    aria-invalid={Boolean(errors.note)}
                    aria-describedby={errors.note ? 'infaq-note-error' : undefined}
                    onChange={(event) => updateField('note', event.target.value)}
                  />
                  {errors.note && (
                    <p id="infaq-note-error" className="infaq-confirm-error" role="alert">
                      {errors.note}
                    </p>
                  )}
                </div>

                {/* Honeypot anti-bot tersembunyi dari pengguna nyata */}
                <div className="infaq-confirm-hp" aria-hidden="true">
                  <label htmlFor="infaq-website">Website</label>
                  <input
                    id="infaq-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={values.website}
                    onChange={(event) => updateField('website', event.target.value)}
                  />
                </div>

                {submitError && (
                  <p className="infaq-confirm-alert infaq-confirm-alert--error" role="alert">
                    <CircleAlert size={18} aria-hidden="true" />
                    {submitError}
                  </p>
                )}

                <button
                  type="submit"
                  className="infaq-confirm-primary-btn infaq-confirm-submit"
                  disabled={submitting}
                >
                  <Send size={18} aria-hidden="true" />
                  {submitting ? 'Mengirim Konfirmasi…' : 'Kirim Konfirmasi & Buka WhatsApp'}
                </button>
              </form>
            </section>

            <aside className="infaq-confirm-aside">
              <section className="infaq-confirm-card infaq-confirm-guide">
                <h3>Alur Konfirmasi Infaq</h3>
                <ol>
                  <li>
                    <strong>Salurkan infaq</strong>
                    <p>Gunakan QRIS atau rekening resmi Masjid Al-Hidayah yang tertera pada halaman Kontak.</p>
                  </li>
                  <li>
                    <strong>Isi formulir singkat ini</strong>
                    <p>Sistem menerbitkan kode referensi unik agar pengurus dapat mencocokkan infaq Anda dengan cepat.</p>
                  </li>
                  <li>
                    <strong>Kirim bukti lewat WhatsApp</strong>
                    <p>Lampirkan foto/tangkapan layar bukti transfer atau QRIS pada pesan WhatsApp yang terbuka otomatis.</p>
                  </li>
                </ol>
              </section>

              <section className="infaq-confirm-card infaq-confirm-privacy">
                <ShieldCheck size={22} aria-hidden="true" />
                <div>
                  <h3>Privasi Pemberi Infaq</h3>
                  <p>
                    Nomor WhatsApp dan catatan Anda hanya terlihat oleh pengurus takmir untuk keperluan verifikasi dan tidak pernah dipublikasikan pada laporan keuangan.
                  </p>
                </div>
              </section>
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}
