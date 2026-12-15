import { Link } from 'react-router'
import { ArrowRight, HandHeart, Info, MessageCircle, ScanLine } from 'lucide-react'
import { resolveUploadedImage } from '../utils/uploadedImage.js'

function isVerifiedBankAccount(account) {
  return Boolean(
    account?.verified === true &&
    account?.name?.trim() &&
    account?.number?.trim() &&
    account?.recipient?.trim()
  )
}

function getVerifiedBankAccounts(donation) {
  if (!donation) return []
  const candidates = Array.isArray(donation.banks) && donation.banks.length
    ? donation.banks
    : [donation.bank, donation.bank2]
  return candidates.filter(isVerifiedBankAccount).slice(0, 4)
}

function BankAccountDetails({ account, confirmed, keyPrefix }) {
  return (
    <dl className="contact-bank">
      {[
        ['Nama bank', account?.name],
        ['Nomor rekening', account?.number],
        ['Atas nama', account?.recipient],
      ].map(([label, value]) => (
        <div key={`${keyPrefix}-${label}`}>
          <dt>{label}</dt>
          <dd>{confirmed ? value.trim() : 'Data belum dikonfirmasi'}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function DonationSection({ donation }) {
  const { qris } = donation ?? {}
  const qrisSrc = resolveUploadedImage(qris?.imageSrc)
  const hasQris = qris?.verified === true && Boolean(qrisSrc)
  const verifiedBanks = getVerifiedBankAccounts(donation)
  const hasBank = verifiedBanks.length > 0

  // Toggle eksplisit dari API (false = disembunyikan); undefined (mode mock) tetap menampilkan kartu placeholder.
  const showQris = donation?.qrisEnabled !== false
  const showBank = donation?.bankEnabled !== false
  const showWhatsappCta = donation?.whatsappEnabled === true && Boolean(String(donation?.contactWhatsapp ?? '').trim())
  const customNote = String(donation?.donationNote ?? '').trim()
  const bankNoteText = customNote || (hasBank
    ? 'Periksa nama penerima sebelum transfer dan simpan bukti infaq.'
    : 'Informasi infaq menunggu konfirmasi pengurus masjid.')
  const visibleCards = Number(showQris) + Number(showBank)

  return (
    <section className="contact-donation" aria-labelledby="donation-heading">
      <h2 id="donation-heading" data-reveal>Infaq</h2>
      {visibleCards === 0 ? (
        <div className="contact-donation-empty">
          <HandHeart aria-hidden="true" />
          <div>
            <h3>Metode infaq sedang disiapkan</h3>
            <p>Informasi metode penyaluran infaq sementara tidak ditampilkan. Silakan hubungi pengurus takmir untuk informasi lebih lanjut.</p>
          </div>
        </div>
      ) : (
        <div className={`contact-donation-grid${visibleCards === 1 ? ' contact-donation-grid--single' : ''}`}>
          {showQris && (
            <article className="contact-donation-card" data-reveal style={{ '--reveal-delay': '0ms' }}>
              <div className="contact-donation-heading"><h3>Pindai QRIS</h3></div>
              <p className="contact-donation-description">Pindai kode QRIS untuk infaq cepat dan aman.</p>
              <figure className="contact-qris">
                {hasQris ? <img src={qrisSrc} alt="QRIS infaq Masjid Al-Hidayah" /> : <div className="contact-qris-placeholder"><ScanLine aria-hidden="true" /></div>}
                <figcaption>{hasQris ? 'QRIS Infaq' : 'Data belum dikonfirmasi'}</figcaption>
              </figure>
            </article>
          )}
          {showBank && (
            <article className="contact-donation-card" data-reveal style={{ '--reveal-delay': `${showQris ? 60 : 0}ms` }}>
              <div className="contact-donation-heading"><h3>Transfer Bank</h3></div>
              <p className="contact-donation-description">Informasi rekening untuk infaq Anda.</p>
              {verifiedBanks.length === 2 ? (
                <div className="contact-bank-list">
                  <BankAccountDetails account={verifiedBanks[0]} confirmed keyPrefix="bank-1" />
                  <span className="contact-bank-divider" aria-hidden="true" />
                  <BankAccountDetails account={verifiedBanks[1]} confirmed keyPrefix="bank-2" />
                </div>
              ) : verifiedBanks.length > 2 ? (
                <div className="contact-bank-grid">
                  {verifiedBanks.map((account, index) => (
                    <div className="contact-bank-item" key={`bank-item-${index + 1}`}>
                      <BankAccountDetails account={account} confirmed keyPrefix={`bank-${index + 1}`} />
                    </div>
                  ))}
                </div>
              ) : (
                <BankAccountDetails
                  account={verifiedBanks[0] ?? null}
                  confirmed={hasBank}
                  keyPrefix={hasBank ? 'bank-1' : 'bank-empty'}
                />
              )}
              <p className="contact-donation-note"><Info aria-hidden="true" />{bankNoteText}</p>
            </article>
          )}
        </div>
      )}
      {!showBank && customNote && (
        <p className="contact-donation-note contact-donation-note--standalone">
          <Info aria-hidden="true" />
          {customNote}
        </p>
      )}
      {showWhatsappCta && (
        <div className="contact-infaq-cta" data-reveal style={{ '--reveal-delay': '120ms' }}>
          <div className="contact-infaq-cta-copy">
            <span className="contact-infaq-cta-icon" aria-hidden="true">
              <MessageCircle size={22} />
            </span>
            <div>
              <h3>Sudah menyalurkan infaq?</h3>
              <p>Kirim konfirmasi infaq agar tercatat dengan baik oleh pengurus takmir dan lanjutkan pengiriman bukti melalui WhatsApp.</p>
            </div>
          </div>
          <Link className="contact-infaq-cta-button" to="/konfirmasi-infaq">
            Konfirmasi Infaq
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      )}
    </section>
  )
}
