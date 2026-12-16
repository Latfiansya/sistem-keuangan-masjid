import { useEffect, useRef, useState } from 'react'
import { Check, Phone } from 'lucide-react'
import OperatingHoursPicker from '../components/OperatingHoursPicker.jsx'
import { getAdminWebsiteSettings, saveAdminWebsiteSettings, validateAdminWebsiteSettings } from '../services/adminWebsiteSettingsService.js'
import { parseOperatingHours } from '../utils/operatingHours.js'
import { dataSource } from '../utils/env.js'
import './AdminWebsiteSettingsPage.css'

export default function AdminWebsiteSettingsPage() {
  const [values, setValues] = useState(null)
  const [initialValues, setInitialValues] = useState(null)
  const [hoursState, setHoursState] = useState(null)
  const [initialHoursState, setInitialHoursState] = useState(null)
  const [error, setError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [cancelMessage, setCancelMessage] = useState('')
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const feedback = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    getAdminWebsiteSettings({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        const parsedHours = parseOperatingHours(data.hours || '')
        setValues(data)
        setInitialValues(data)
        setHoursState(parsedHours)
        setInitialHoursState(parsedHours)
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (saved || submitError || cancelMessage) feedback.current?.scrollIntoView({ block: 'nearest' })
  }, [saved, submitError, cancelMessage])

  function handleChange(event) {
    const { name, type, value, checked } = event.target
    setValues((previous) => ({ ...previous, [name]: type === 'checkbox' ? checked : value }))
    setErrors((previous) => {
      const next = { ...previous, [name]: '' }
      if (name === 'phone2' || name === 'phoneNote2') {
        next.phone2 = ''
        next.phoneNote2 = ''
      }
      return next
    })
    setSaved(false)
    setSubmitError('')
    setCancelMessage('')
  }

  function handleHoursChange(nextHoursString, nextHoursState) {
    setValues((previous) => ({ ...previous, hours: nextHoursString }))
    setHoursState(nextHoursState)
    setErrors((previous) => ({ ...previous, hours: '' }))
    setSaved(false)
    setSubmitError('')
    setCancelMessage('')
  }

  function handleCancel() {
    if (!initialValues) return
    setValues({ ...initialValues })
    setHoursState(parseOperatingHours(initialValues.hours || ''))
    setErrors({})
    setSaved(false)
    setSubmitError('')
    setCancelMessage('Perubahan yang belum disimpan dibatalkan. Form kembali ke data tersimpan terakhir.')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (saving) return
    const validation = validateAdminWebsiteSettings({ ...values, hoursState })
    setErrors(validation)
    setSaved(false)
    setSubmitError('')
    setCancelMessage('')
    if (Object.keys(validation).length) {
      const firstKey = Object.keys(validation)[0]
      if (firstKey === 'hours') {
        document.getElementById('admin-settings-hours')?.focus()
      } else {
        event.currentTarget.elements.namedItem(firstKey)?.focus()
      }
      return
    }
    if (dataSource === 'mock') {
      const nextHours = parseOperatingHours(values.hours || '')
      setInitialValues({ ...values })
      setInitialHoursState(hoursState || nextHours)
      setSaved(true)
      return
    }
    setSaving(true)
    try {
      const updated = await saveAdminWebsiteSettings(values)
      const parsedHours = parseOperatingHours(updated.hours || '')
      setValues(updated)
      setInitialValues(updated)
      setHoursState(parsedHours)
      setInitialHoursState(parsedHours)
      setSaved(true)
    } catch (cause) {
      setSubmitError(cause.message)
    } finally {
      setSaving(false)
    }
  }

  const trackedFields = ['phone', 'phoneNote', 'phone2', 'phoneNote2', 'hours', 'address', 'mapsUrl', 'mapLabel']
  const hasChanges = Boolean(
    values && initialValues && (
      trackedFields.some((field) => String(values[field] ?? '') !== String(initialValues[field] ?? '')) ||
      Boolean(values.publicReportEnabled) !== Boolean(initialValues.publicReportEnabled) ||
      JSON.stringify(hoursState) !== JSON.stringify(initialHoursState)
    )
  )

  return (
    <div className="admin-settings">
      <header className="admin-settings-heading">
        <div><h2>Kontak &amp; Pengaturan Website</h2><p>Kelola informasi kontak dan pengaturan umum website</p></div>
      </header>
      {error ? <p className="admin-dashboard-state" role="alert">{error}</p> : !values ? <p className="admin-dashboard-state" role="status">Memuat kontak dan pengaturan website…</p> : (
        <form id="admin-settings-form" className="admin-panel admin-settings-form" noValidate onSubmit={handleSubmit} aria-label="Formulir kontak dan pengaturan website" aria-describedby={dataSource === 'mock' ? 'admin-settings-note' : undefined} aria-busy={saving}>
          <h3><Phone size={18} aria-hidden="true" />Informasi Kontak</h3>
          <div className="admin-settings-contact-blocks">
            <fieldset className="admin-settings-contact-block">
              <div className="admin-settings-contact-head">
                <legend>Kontak 1 <span className="admin-settings-contact-badge admin-settings-contact-badge--primary">Utama</span></legend>
                <p className="admin-settings-note">Nomor utama ini juga digunakan sebagai tujuan WhatsApp untuk fitur Konfirmasi Infaq.</p>
              </div>
              <div className="admin-settings-grid">
                <div className="admin-settings-field">
                  <label htmlFor="admin-settings-phone">Nomor Telepon</label>
                  <input id="admin-settings-phone" name="phone" type="tel" autoComplete="tel" maxLength={20} placeholder="Contoh: 081234567890" value={values.phone ?? ''} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'admin-settings-phone-error' : undefined} />
                  {errors.phone && <p id="admin-settings-phone-error" className="admin-settings-error" role="alert">{errors.phone}</p>}
                </div>
                <div className="admin-settings-field">
                  <label htmlFor="admin-settings-phoneNote">Nama Kontak</label>
                  <input id="admin-settings-phoneNote" name="phoneNote" maxLength={100} placeholder="Contoh: Sekretariat Takmir / H. Ahmad" value={values.phoneNote ?? ''} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.phoneNote)} aria-describedby={errors.phoneNote ? 'admin-settings-phoneNote-error' : undefined} />
                  {errors.phoneNote && <p id="admin-settings-phoneNote-error" className="admin-settings-error" role="alert">{errors.phoneNote}</p>}
                </div>
              </div>
            </fieldset>
            <fieldset className="admin-settings-contact-block">
              <div className="admin-settings-contact-head">
                <legend>Kontak 2 <span className="admin-settings-contact-badge">Opsional</span></legend>
                <p className="admin-settings-note">Nomor kontak tambahan pengurus yang ditampilkan di halaman Kontak publik.</p>
              </div>
              <div className="admin-settings-grid">
                <div className="admin-settings-field">
                  <label htmlFor="admin-settings-phone2">Nomor Telepon 2</label>
                  <input id="admin-settings-phone2" name="phone2" type="tel" autoComplete="tel" maxLength={20} placeholder="Contoh: 081398765432" value={values.phone2 ?? ''} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.phone2)} aria-describedby={errors.phone2 ? 'admin-settings-phone2-error' : undefined} />
                  {errors.phone2 && <p id="admin-settings-phone2-error" className="admin-settings-error" role="alert">{errors.phone2}</p>}
                </div>
                <div className="admin-settings-field">
                  <label htmlFor="admin-settings-phoneNote2">Nama Kontak 2</label>
                  <input id="admin-settings-phoneNote2" name="phoneNote2" maxLength={100} placeholder="Contoh: Bendahara / Ibu Siti" value={values.phoneNote2 ?? ''} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.phoneNote2)} aria-describedby={errors.phoneNote2 ? 'admin-settings-phoneNote2-error' : undefined} />
                  {errors.phoneNote2 && <p id="admin-settings-phoneNote2-error" className="admin-settings-error" role="alert">{errors.phoneNote2}</p>}
                </div>
              </div>
            </fieldset>
          </div>
          <div className="admin-settings-field">
            <label htmlFor="admin-settings-hours">Jam Operasional</label>
            <OperatingHoursPicker
              id="admin-settings-hours"
              value={values.hours ?? ''}
              disabled={saving}
              error={errors.hours}
              ariaDescribedBy={errors.hours ? 'admin-settings-hours-error' : undefined}
              onChange={handleHoursChange}
            />
            {errors.hours && <p id="admin-settings-hours-error" className="admin-settings-error" role="alert">{errors.hours}</p>}
          </div>
          <div className="admin-settings-field">
            <label htmlFor="admin-settings-address">Alamat Lengkap</label>
            <textarea id="admin-settings-address" name="address" rows={3} maxLength={500} autoComplete="street-address" value={values.address} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.address)} aria-describedby={errors.address ? 'admin-settings-address-error' : undefined} />
            {errors.address && <p id="admin-settings-address-error" className="admin-settings-error" role="alert">{errors.address}</p>}
          </div>
          <div className="admin-settings-field">
            <label htmlFor="admin-settings-mapsUrl">Link Google Maps</label>
            <input id="admin-settings-mapsUrl" name="mapsUrl" type="url" maxLength={2048} placeholder="Contoh: https://maps.app.goo.gl/..." value={values.mapsUrl} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.mapsUrl)} aria-describedby={errors.mapsUrl ? 'admin-settings-mapsUrl-error' : 'admin-settings-mapsUrl-help'} />
            <p id="admin-settings-mapsUrl-help" className="admin-settings-note">Isi tautan Google Maps resmi masjid untuk mengaktifkan peta interaktif dan tombol Buka Google Maps pada halaman Kontak.</p>
            {errors.mapsUrl && <p id="admin-settings-mapsUrl-error" className="admin-settings-error" role="alert">{errors.mapsUrl}</p>}
          </div>
          <div className="admin-settings-field">
            <label htmlFor="admin-settings-mapLabel">Label Peta</label>
            <input id="admin-settings-mapLabel" name="mapLabel" maxLength={100} placeholder="Contoh: Sorolaten, Sidokarto" value={values.mapLabel ?? ''} disabled={saving} onChange={handleChange} aria-invalid={Boolean(errors.mapLabel)} aria-describedby={errors.mapLabel ? 'admin-settings-mapLabel-error' : undefined} />
            {errors.mapLabel && <p id="admin-settings-mapLabel-error" className="admin-settings-error" role="alert">{errors.mapLabel}</p>}
          </div>
          <label className="admin-settings-report" htmlFor="admin-settings-publicReportEnabled">
            <span><strong>Laporan Keuangan Publik</strong><span id="admin-settings-report-description" className="admin-settings-report-description">Tampilkan akses laporan di website</span></span>
            <span className="admin-settings-switch"><input id="admin-settings-publicReportEnabled" name="publicReportEnabled" type="checkbox" role="switch" checked={values.publicReportEnabled} disabled={saving} onChange={handleChange} aria-describedby={dataSource === 'mock' ? 'admin-settings-report-description admin-settings-note' : 'admin-settings-report-description'} /><span className="admin-settings-switch-track" aria-hidden="true" /></span>
          </label>
          {dataSource === 'mock' && <p id="admin-settings-note" className="admin-settings-note">Mode simulasi. Perubahan hilang saat keluar atau memuat ulang halaman. Kontak dan akses laporan publik tidak berubah; toggle ini bukan pengaman laporan.</p>}
          <footer className="admin-content-footer">
            <div>
              <strong>{dataSource === 'mock' ? 'Simpan pengaturan (simulasi)' : 'Simpan kontak & pengaturan website'}</strong>
              <p>
                {hasChanges
                  ? (dataSource === 'mock'
                      ? 'Ada perubahan yang belum disimpan di sesi lokal. Klik Simpan Perubahan atau Batal untuk mengembalikan.'
                      : 'Ada perubahan yang belum disimpan ke database. Klik Simpan Perubahan untuk menerapkan atau Batal untuk membatalkan.')
                  : 'Belum ada perubahan tertunda. Ubah kontak, jam operasional, atau pengaturan website lalu klik Simpan Perubahan.'}
              </p>
            </div>
            <div className="admin-content-footer-actions">
              <button type="button" className="admin-content-footer-cancel" onClick={handleCancel} disabled={saving || !hasChanges}>Batal</button>
              <button className="admin-content-footer-save" type="submit" disabled={saving || !hasChanges}><Check size={15} aria-hidden="true" />{saving ? 'Menyimpan…' : 'Simpan Perubahan'}</button>
            </div>
          </footer>
          {submitError && <p className="admin-settings-error" ref={feedback} role="alert">{submitError}</p>}
          {cancelMessage && <p className="admin-settings-feedback" ref={feedback} role="status">{cancelMessage}</p>}
          {saved && <p className="admin-settings-feedback" ref={feedback} role="status">{dataSource === 'mock' ? 'Simulasi berhasil. Pengaturan tersimpan sementara di halaman ini, belum tersimpan permanen ke server. Kontak dan akses laporan publik tidak berubah.' : 'Pengaturan kontak dan website berhasil disimpan ke database.'}</p>}
        </form>
      )}
    </div>
  )
}
