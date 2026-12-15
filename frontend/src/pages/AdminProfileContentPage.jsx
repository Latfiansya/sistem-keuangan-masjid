import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, History, ListChecks, Pencil, Plus, Trash2, TriangleAlert, Users, X } from 'lucide-react'
import {
  createAdminProfileContent,
  deleteAdminProfileContent,
  emptyProfileContentValues,
  getAdminProfileContent,
  profileContentSections,
  resolveOfficerCardStyle,
  updateAdminProfileContent,
  validateProfileContent,
} from '../services/adminProfileContentService.js'
import { dataSource } from '../utils/env.js'
import '../components/AdminModalDialog.css'
import './AdminProfileContentPage.css'

const sectionIcons = { missions: ListChecks, programs: BookOpen, history: History, officers: Users }

function cloneProfileContent(content) {
  if (!content) return null
  return Object.fromEntries(
    profileContentSections.map((section) => [
      section.id,
      (content[section.id] || []).map((item) => ({ ...item })),
    ])
  )
}

// Judul dan keterangan singkat tiap kartu sesuai jenis konten.
function describeItem(sectionId, item, activeIndex = 0) {
  if (sectionId === 'missions') return { title: item.text, details: [`Urutan ${item.order}`] }
  if (sectionId === 'programs') return { title: item.title, details: [item.description, `Urutan ${item.order}`] }
  if (sectionId === 'history') return { title: `${item.year} · ${item.title}`, details: [item.era, item.placeName, `Urutan ${item.order}`].filter(Boolean) }
  const cardStyle = resolveOfficerCardStyle(item, activeIndex)
  const cardStyleLabel = cardStyle === 'lime' ? 'Kartu Hijau Terang' : 'Kartu Putih'
  return { title: item.name, details: [item.role, item.note, cardStyleLabel, `Urutan ${item.order}`].filter(Boolean) }
}

function getOfficerActiveIndex(items, targetIndex) {
  const target = items[targetIndex]
  if (!target || target.active === false) return targetIndex
  let activePosition = 0
  for (let i = 0; i < targetIndex; i += 1) {
    if (items[i]?.active !== false) activePosition += 1
  }
  return activePosition
}

function ProfileContentDialog({ mode, section, item, activeIndex = 0, onStage, onClose, returnFocusRef }) {
  const dialogRef = useRef(null)
  const deleting = mode === 'delete'
  const [values, setValues] = useState(() => {
    if (!item) return emptyProfileContentValues(section.id)
    if (section.id === 'officers') {
      return { ...item, cardStyle: resolveOfficerCardStyle(item, activeIndex) }
    }
    return { ...item }
  })
  const [errors, setErrors] = useState({})
  const label = section.singular.toLowerCase()

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector(deleting ? '.admin-crud-cancel' : 'input, textarea')?.focus()
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [deleting, returnFocusRef])

  function change(key, value) {
    setValues((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => ({ ...previous, [key]: '', form: '' }))
  }

  function submit(event) {
    event.preventDefault()
    if (!deleting) {
      const validation = validateProfileContent(section.id, values)
      setErrors(validation)
      const firstInvalid = Object.keys(validation)[0]
      if (firstInvalid) {
        dialogRef.current.querySelector(`[name="${firstInvalid}"]`)?.focus()
        return
      }
    }
    onStage({ mode, section, item, values })
  }

  const titleId = 'admin-content-dialog-title'
  const heading = deleting ? `Hapus ${section.singular}?` : `${mode === 'edit' ? 'Ubah' : 'Tambah'} ${section.singular}`
  return (
    <dialog ref={dialogRef} className={`admin-crud-dialog${deleting ? ' admin-crud-dialog--delete' : ''}`} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header>
        <h2 id={titleId}>{heading}</h2>
        <button type="button" aria-label={`Tutup dialog ${label}`} onClick={onClose}><X size={22} aria-hidden="true" /></button>
      </header>
      <form noValidate onSubmit={submit}>
        {deleting ? (
          <div className="admin-crud-warning">
            <TriangleAlert size={22} aria-hidden="true" />
            <p>Hapus {label} <strong>{describeItem(section.id, item).title}</strong> dari draf? Perubahan permanen berlaku setelah klik Simpan Perubahan.</p>
          </div>
        ) : section.fields.map((field) => {
          const id = `admin-content-${field.key}`
          if (field.type === 'boolean') {
            return (
              <label key={field.key} className="admin-crud-checkbox" htmlFor={id}>
                <input id={id} name={field.key} type="checkbox" checked={values[field.key] !== false} onChange={(event) => change(field.key, event.target.checked)} />
                {field.label}
              </label>
            )
          }
          if (field.type === 'choice') {
            const selectedValue = values[field.key] || field.defaultValue
            return (
              <fieldset key={field.key} className="admin-crud-field admin-card-style-fieldset">
                <legend>{field.label}</legend>
                <div className="admin-card-style-options">
                  {(field.options || []).map((option) => {
                    const selected = selectedValue === option.value
                    return (
                      <label
                        key={option.value}
                        className={`admin-card-style-option admin-card-style-option--${option.value}${selected ? ' is-selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name={field.key}
                          value={option.value}
                          checked={selected}
                          onChange={() => change(field.key, option.value)}
                        />
                        <span className="admin-card-style-preview" aria-hidden="true" />
                        <span className="admin-card-style-label">{option.label}</span>
                      </label>
                    )
                  })}
                </div>
                {errors[field.key] && <p id={`${id}-error`} className="admin-crud-error" role="alert">{errors[field.key]}</p>}
              </fieldset>
            )
          }
          const common = {
            id,
            name: field.key,
            value: values[field.key] ?? '',
            placeholder: field.placeholder,
            'aria-invalid': Boolean(errors[field.key]),
            'aria-describedby': errors[field.key] ? `${id}-error` : undefined,
            onChange: (event) => change(field.key, event.target.value),
          }
          return (
            <div key={field.key} className="admin-crud-field">
              <label htmlFor={id}>{field.label}{field.required ? ' *' : field.type === 'integer' ? '' : ' (Opsional)'}</label>
              {field.type === 'textarea'
                ? <textarea {...common} rows={3} maxLength={field.max} />
                : field.type === 'integer'
                  ? <input {...common} type="number" inputMode="numeric" min={field.min} max={field.max} step={1} />
                  : <input {...common} maxLength={field.max} />}
              {errors[field.key] && <p id={`${id}-error`} className="admin-crud-error" role="alert">{errors[field.key]}</p>}
            </div>
          )
        })}
        {errors.form && <p className="admin-crud-error" role="alert">{errors.form}</p>}
        <footer>
          <button type="button" className="admin-crud-cancel" onClick={onClose}>Batal</button>
          <button type="submit" className={deleting ? 'admin-crud-delete-confirm' : 'admin-crud-save'}>
            {deleting ? <Trash2 size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            {deleting ? 'Hapus dari Draf' : 'Terapkan ke Draf'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

// Accordion vertikal penuh untuk 4 bagian Konten Profil (Desktop & Mobile).
export function ProfileContentAccordion({
  sections = profileContentSections,
  content,
  openSections = {},
  onToggle,
  onOpenDialog,
  disableAdd = false,
  saving = false,
}) {
  return (
    <div className="admin-content-accordion">
      {sections.map((section) => {
        const Icon = sectionIcons[section.id]
        const items = content?.[section.id] || []
        const isOpen = Boolean(openSections[section.id])
        const triggerId = `admin-content-trigger-${section.id}`
        const panelId = `admin-content-panel-${section.id}`
        return (
          <section key={section.id} className={`admin-panel admin-content-section${isOpen ? ' is-open' : ''}`}>
            <h3 className="admin-content-accordion-heading">
              <button
                type="button"
                id={triggerId}
                className="admin-content-accordion-trigger"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => onToggle(section.id)}
              >
                <span className="admin-content-icon"><Icon size={18} aria-hidden="true" /></span>
                <span className="admin-content-accordion-meta">
                  <span className="admin-content-accordion-title">
                    {section.title} <span className="admin-content-count">({items.length})</span>
                  </span>
                  <span className="admin-content-accordion-desc">{section.description}</span>
                </span>
                <ChevronDown size={18} className={`admin-content-chevron${isOpen ? ' is-open' : ''}`} aria-hidden="true" />
              </button>
            </h3>
            {isOpen && (
              <div id={panelId} role="region" aria-labelledby={triggerId} className="admin-content-accordion-body">
                <div className="admin-content-accordion-toolbar">
                  <button
                    className="admin-content-add"
                    type="button"
                    disabled={disableAdd || saving}
                    onClick={(event) => onOpenDialog('add', section, null, event)}
                  >
                    <Plus size={16} aria-hidden="true" />Tambah {section.singular}
                  </button>
                </div>
                {items.length ? (
                  <ul className="admin-content-list">
                    {items.map((item, itemIndex) => {
                      const activeIndex = section.id === 'officers' ? getOfficerActiveIndex(items, itemIndex) : itemIndex
                      const { title, details } = describeItem(section.id, item, activeIndex)
                      return (
                        <li key={item.id} className="admin-content-item">
                          <div className="admin-content-copy">
                            <h4>
                              {title}
                              {item.active === false && <span className="admin-content-hidden">Disembunyikan</span>}
                              {item._draftState === 'new' && <span className="admin-draft-badge admin-draft-badge--new">Draf baru</span>}
                              {item._draftState === 'edited' && <span className="admin-draft-badge">Diubah</span>}
                            </h4>
                            {details.length > 0 && <p>{details.join(' · ')}</p>}
                          </div>
                          <div className="admin-content-actions">
                            <button type="button" disabled={saving} aria-label={`Ubah ${section.singular.toLowerCase()} ${title}`} title={`Ubah ${section.singular.toLowerCase()}`} onClick={(event) => onOpenDialog('edit', section, item, event, activeIndex)}><Pencil size={16} aria-hidden="true" /></button>
                            <button type="button" disabled={saving} aria-label={`Hapus ${section.singular.toLowerCase()} ${title}`} title={`Hapus ${section.singular.toLowerCase()}`} onClick={(event) => onOpenDialog('delete', section, item, event, activeIndex)}><Trash2 size={16} aria-hidden="true" /></button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                ) : <p className="admin-content-empty">Belum ada data {section.singular.toLowerCase()}.</p>}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

export default function AdminProfileContentPage() {
  const mock = dataSource === 'mock'
  const [savedContent, setSavedContent] = useState(null)
  const [draftContent, setDraftContent] = useState(null)
  const [deletedItems, setDeletedItems] = useState([])
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [feedbackError, setFeedbackError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [openSections, setOpenSections] = useState(() => ({}))
  const tempIdRef = useRef(1)
  const returnFocusRef = useRef(null)
  const feedbackRef = useRef(null)

  useEffect(() => {
    if (feedback) feedbackRef.current?.scrollIntoView({ block: 'nearest' })
  }, [feedback])

  const reloadContent = useCallback(async ({ signal } = {}) => {
    const data = await getAdminProfileContent({ signal })
    setSavedContent(cloneProfileContent(data))
    setDraftContent(cloneProfileContent(data))
    setDeletedItems([])
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getAdminProfileContent({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setSavedContent(cloneProfileContent(data))
        setDraftContent(cloneProfileContent(data))
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [])

  const pendingCount = useMemo(() => {
    if (!draftContent) return 0
    const stagedItems = profileContentSections.reduce(
      (sum, section) => sum + (draftContent[section.id] || []).filter((item) => item._draftState).length,
      0
    )
    return deletedItems.length + stagedItems
  }, [draftContent, deletedItems])

  function toggleSection(sectionId) {
    setOpenSections((previous) => ({ ...previous, [sectionId]: !previous[sectionId] }))
  }

  function openDialog(mode, section, item, event, activeIndex = 0) {
    if (saving) return
    returnFocusRef.current = event.currentTarget
    setFeedback('')
    setFeedbackError(false)
    setDialog({ mode, section, item, activeIndex })
  }

  function handleStage({ mode, section, item, values }) {
    setDraftContent((previous) => {
      if (!previous) return previous
      const next = cloneProfileContent(previous)
      const list = next[section.id]
      if (mode === 'delete') {
        next[section.id] = list.filter((entry) => entry.id !== item.id)
        return next
      }

      const normalized = {
        ...values,
        order: Number(values.order) || 0,
        ...(section.id === 'history' ? { year: Number(values.year) || values.year } : {}),
      }

      if (mode === 'add') {
        list.push({
          ...normalized,
          id: `__draft_${section.id}_${tempIdRef.current++}`,
          _draftState: 'new',
        })
        list.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        return next
      }

      next[section.id] = list.map((entry) =>
        entry.id === item.id
          ? { ...entry, ...normalized, _draftState: entry._draftState === 'new' ? 'new' : 'edited' }
          : entry
      ).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
      return next
    })

    if (mode === 'delete' && item._draftState !== 'new') {
      setDeletedItems((previous) =>
        previous.some((entry) => entry.sectionId === section.id && entry.id === item.id)
          ? previous
          : [...previous, { sectionId: section.id, id: item.id }]
      )
    }

    setDialog(null)
    setFeedbackError(false)
    const action = mode === 'delete' ? 'ditandai untuk dihapus' : mode === 'edit' ? 'diperbarui di draf' : 'ditambahkan ke draf'
    setFeedback(`${section.singular} ${action}. Klik Simpan Perubahan di bagian bawah untuk menyimpan.`)
  }

  function handleCancelAll() {
    if (!savedContent || saving) return
    setDraftContent(cloneProfileContent(savedContent))
    setDeletedItems([])
    setFeedbackError(false)
    setFeedback('Perubahan konten profil yang belum disimpan dibatalkan. Daftar kembali ke data tersimpan terakhir.')
  }

  async function handleSaveAll() {
    if (!draftContent || saving || pendingCount === 0) return
    setSaving(true)
    setFeedback('')
    setFeedbackError(false)
    try {
      for (const removed of deletedItems) {
        await deleteAdminProfileContent(removed.sectionId, removed.id)
      }
      for (const section of profileContentSections) {
        const items = draftContent[section.id] || []
        for (const item of items) {
          if (item._draftState === 'edited') {
            const payload = { ...item }
            delete payload._draftState
            await updateAdminProfileContent(section.id, item.id, payload)
          } else if (item._draftState === 'new') {
            const payload = { ...item }
            delete payload._draftState
            delete payload.id
            await createAdminProfileContent(section.id, payload)
          }
        }
      }
      await reloadContent()
      setFeedback(`Seluruh perubahan konten profil berhasil disimpan${mock ? ' (simulasi, belum tersimpan ke server).' : ' ke database.'}`)
    } catch (cause) {
      await reloadContent().catch(() => {})
      setFeedbackError(true)
      setFeedback(`Sebagian atau seluruh perubahan gagal disimpan: ${cause.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-content">
      <header className="admin-content-heading">
        <div><h2>Konten Profil</h2><p>Kelola misi, program, sejarah, dan pengurus yang tampil di website</p></div>
      </header>
      {error ? <p className="admin-dashboard-state" role="alert">{error}</p> : !draftContent ? <p className="admin-dashboard-state" role="status">Memuat konten profil…</p> : (
        <>
          <ProfileContentAccordion
            sections={profileContentSections}
            content={draftContent}
            openSections={openSections}
            onToggle={toggleSection}
            onOpenDialog={openDialog}
            disableAdd={Boolean(dialog)}
            saving={saving}
          />
          <p className="admin-content-note">{mock ? 'Mode simulasi: perubahan hanya berlaku selama halaman admin terbuka dan hilang saat dimuat ulang. Halaman publik tidak berubah.' : 'Visi diatur pada menu Profil Masjid.'}</p>
          <footer className="admin-content-footer">
            <div>
              <strong>{mock ? 'Simpan konten profil (simulasi)' : 'Simpan perubahan konten profil'}</strong>
              <p>
                {pendingCount > 0
                  ? `${pendingCount} perubahan belum disimpan. Klik Simpan Perubahan untuk menerapkan atau Batal untuk membatalkan.`
                  : 'Belum ada perubahan tertunda. Tambah, ubah, atau hapus item lalu klik Simpan Perubahan.'}
              </p>
            </div>
            <div className="admin-content-footer-actions">
              <button type="button" className="admin-content-footer-cancel" onClick={handleCancelAll} disabled={saving || pendingCount === 0}>Batal</button>
              <button type="button" className="admin-content-footer-save" onClick={handleSaveAll} disabled={saving || pendingCount === 0}>
                <Check size={15} aria-hidden="true" />
                {saving ? 'Menyimpan…' : 'Simpan Perubahan'}
              </button>
            </div>
          </footer>
          {feedback && (
            <p ref={feedbackRef} className={feedbackError ? 'admin-crud-feedback admin-crud-feedback--error' : 'admin-crud-feedback'} role={feedbackError ? 'alert' : 'status'}>
              {feedback}
            </p>
          )}
        </>
      )}
      {dialog && <ProfileContentDialog {...dialog} onStage={handleStage} onClose={() => setDialog(null)} returnFocusRef={returnFocusRef} />}
    </div>
  )
}
