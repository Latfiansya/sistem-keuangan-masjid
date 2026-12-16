import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, Clock, Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import CustomSelect from '../components/CustomSelect.jsx'
import { createAdminAgenda, deleteAdminAgenda, getAdminAgenda, updateAdminAgenda, validateAdminAgenda } from '../services/agendaService.js'
import { dataSource } from '../utils/env.js'
import '../components/AdminModalDialog.css'
import './AdminAgendaPage.css'

const FREQUENCY_OPTIONS = [
  { value: 'weekly', label: 'Mingguan' },
  { value: 'monthly', label: 'Bulanan' },
  { value: 'yearly', label: 'Tahunan / PHBI' },
]

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function cloneAgenda(agenda) {
  if (!agenda) return null
  return {
    ...agenda,
    groups: agenda.groups.map((group) => ({
      ...group,
      items: group.items.map((item) => ({ ...item })),
    })),
  }
}

function AgendaDialog({ mode, item, draftAgenda, onStage, onClose, returnFocusRef, fallbackFocusRef }) {
  const dialogRef = useRef(null)
  const deleting = mode === 'delete'
  const [values, setValues] = useState(() => ({
    name: item?.name || '',
    frequency: item?.frequency || 'weekly',
    schedule: item?.schedule || '',
    order: item?.order ?? 1,
    active: item?.active !== false,
  }))
  const [errors, setErrors] = useState({})

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = returnFocusRef.current
    const fallback = fallbackFocusRef.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    dialog.querySelector(deleting ? '.admin-crud-cancel' : 'input[name="name"]')?.focus()
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      const target = trigger?.isConnected ? trigger : fallback
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
  }, [deleting, returnFocusRef, fallbackFocusRef])

  function change(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }))
    setErrors((previous) => ({ ...previous, [name]: '', form: '' }))
  }

  function submit(event) {
    event.preventDefault()
    if (!deleting) {
      const validation = validateAdminAgenda(values)
      const targetGroup = draftAgenda?.groups?.find((group) => group.id === values.frequency)
      const hasDuplicate = targetGroup?.items?.some(
        (existing) => existing.id !== item?.id && normalizeKey(existing.name) === normalizeKey(values.name)
      )
      if (!validation.name && hasDuplicate) {
        validation.name = 'Nama kegiatan dengan frekuensi yang sama sudah ada.'
      }
      setErrors(validation)
      if (Object.keys(validation).length) {
        const firstInvalid = Object.keys(validation)[0]
        const focusTarget = dialogRef.current.querySelector(`[data-field-focus="${firstInvalid}"], [name="${firstInvalid}"]:not([type="hidden"])`)
        focusTarget?.focus()
        return
      }
    }
    onStage({
      mode,
      item,
      values: {
        ...values,
        name: values.name.trim(),
        schedule: values.schedule.trim(),
        order: Number(values.order) || 0,
      },
    })
  }

  return (
    <dialog ref={dialogRef} className={`admin-crud-dialog${deleting ? ' admin-crud-dialog--delete' : ''}`} aria-labelledby="admin-agenda-dialog-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header>
        <h2 id="admin-agenda-dialog-title">{deleting ? 'Hapus Agenda?' : mode === 'edit' ? 'Ubah Agenda' : 'Tambah Agenda'}</h2>
        <button type="button" aria-label="Tutup dialog agenda" onClick={onClose}><X size={22} aria-hidden="true" /></button>
      </header>
      <form noValidate onSubmit={submit}>
        {deleting ? (
          <div className="admin-crud-warning">
            <TriangleAlert size={22} aria-hidden="true" />
            <p>Hapus kegiatan <strong>{item.name}</strong> ({item.schedule}) dari draf agenda? Perubahan permanen berlaku setelah klik Simpan Perubahan.</p>
          </div>
        ) : (
          <>
            <div className="admin-crud-field">
              <label htmlFor="admin-agenda-name">Nama Kegiatan *</label>
              <input id="admin-agenda-name" name="name" maxLength={150} value={values.name} onChange={(event) => change('name', event.target.value)} aria-invalid={Boolean(errors.name)} />
              {errors.name && <p className="admin-crud-error" role="alert">{errors.name}</p>}
            </div>
            <div className="admin-crud-row">
              <div className="admin-crud-field">
                <label htmlFor="admin-agenda-frequency">Frekuensi *</label>
                <CustomSelect
                  id="admin-agenda-frequency"
                  name="frequency"
                  compact
                  value={values.frequency}
                  options={FREQUENCY_OPTIONS}
                  ariaLabel="Frekuensi agenda"
                  ariaInvalid={Boolean(errors.frequency)}
                  onChange={(nextValue) => change('frequency', nextValue)}
                />
                {errors.frequency && <p className="admin-crud-error" role="alert">{errors.frequency}</p>}
              </div>
              <div className="admin-crud-field">
                <label htmlFor="admin-agenda-order">Urutan Tampil</label>
                <input id="admin-agenda-order" name="order" type="number" min={0} max={32767} value={values.order} onChange={(event) => change('order', Number(event.target.value))} aria-invalid={Boolean(errors.order)} />
                {errors.order && <p className="admin-crud-error" role="alert">{errors.order}</p>}
              </div>
            </div>
            <div className="admin-crud-field">
              <label htmlFor="admin-agenda-schedule">Jadwal / Waktu Pelaksanaan *</label>
              <input id="admin-agenda-schedule" name="schedule" maxLength={150} placeholder="Contoh: Rabu Malam atau Bulan Ramadhan" value={values.schedule} onChange={(event) => change('schedule', event.target.value)} aria-invalid={Boolean(errors.schedule)} />
              {errors.schedule && <p className="admin-crud-error" role="alert">{errors.schedule}</p>}
            </div>
            <label className="admin-crud-checkbox" htmlFor="admin-agenda-active">
              <input id="admin-agenda-active" name="active" type="checkbox" checked={values.active} onChange={(event) => change('active', event.target.checked)} />
              Tampilkan agenda di website publik
            </label>
          </>
        )}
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

export default function AdminAgendaPage() {
  const apiEnabled = dataSource !== 'mock'
  const [savedAgenda, setSavedAgenda] = useState(null)
  const [draftAgenda, setDraftAgenda] = useState(null)
  const [deletedIds, setDeletedIds] = useState([])
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [feedbackError, setFeedbackError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialog, setDialog] = useState(null)
  const tempIdRef = useRef(1)
  const returnFocusRef = useRef(null)
  const addButtonRef = useRef(null)
  const feedbackRef = useRef(null)

  useEffect(() => {
    if (feedback) feedbackRef.current?.scrollIntoView({ block: 'nearest' })
  }, [feedback])

  const reloadAgenda = useCallback(async ({ signal } = {}) => {
    const data = await getAdminAgenda({ signal })
    setSavedAgenda(cloneAgenda(data))
    setDraftAgenda(cloneAgenda(data))
    setDeletedIds([])
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getAdminAgenda({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setSavedAgenda(cloneAgenda(data))
        setDraftAgenda(cloneAgenda(data))
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [])

  const pendingCount = useMemo(() => {
    if (!draftAgenda) return 0
    const stagedItems = draftAgenda.groups.reduce(
      (sum, group) => sum + group.items.filter((item) => item._draftState).length,
      0
    )
    return deletedIds.length + stagedItems
  }, [draftAgenda, deletedIds])

  function openDialog(mode, item, groupId, event) {
    if (!apiEnabled || saving) return
    returnFocusRef.current = event.currentTarget
    setFeedback('')
    setFeedbackError(false)
    setDialog({ mode, item: item ? { ...item, frequency: item.frequency || groupId } : null })
  }

  function handleStage({ mode, item, values }) {
    setDraftAgenda((previous) => {
      if (!previous) return previous
      const next = cloneAgenda(previous)
      if (mode === 'delete') {
        for (const group of next.groups) {
          group.items = group.items.filter((entry) => entry.id !== item.id)
        }
        return next
      }

      if (mode === 'add') {
        const tempId = `__draft_agenda_${tempIdRef.current++}`
        const targetGroup = next.groups.find((group) => group.id === values.frequency) || next.groups[0]
        targetGroup.items.push({
          id: tempId,
          name: values.name,
          frequency: values.frequency,
          schedule: values.schedule,
          order: values.order,
          active: values.active,
          _draftState: 'new',
        })
        targetGroup.items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        return next
      }

      // Mode edit: hapus dari grup lama dan masukkan ke grup baru (atau grup sama) dengan status staged.
      let preservedState = 'edited'
      for (const group of next.groups) {
        const existing = group.items.find((entry) => entry.id === item.id)
        if (existing?._draftState === 'new') preservedState = 'new'
        group.items = group.items.filter((entry) => entry.id !== item.id)
      }
      const targetGroup = next.groups.find((group) => group.id === values.frequency) || next.groups[0]
      targetGroup.items.push({
        ...item,
        name: values.name,
        frequency: values.frequency,
        schedule: values.schedule,
        order: values.order,
        active: values.active,
        _draftState: preservedState,
      })
      targetGroup.items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      return next
    })

    if (mode === 'delete' && item._draftState !== 'new') {
      setDeletedIds((previous) => (previous.includes(item.id) ? previous : [...previous, item.id]))
    }

    setDialog(null)
    setFeedbackError(false)
    const label = mode === 'delete' ? `Agenda "${item.name}" ditandai untuk dihapus` : mode === 'edit' ? `Perubahan agenda "${values.name}" masuk ke draf` : `Agenda "${values.name}" ditambahkan ke draf`
    setFeedback(`${label}. Klik Simpan Perubahan di bagian bawah untuk menyimpan ke database.`)
  }

  function handleCancelAll() {
    if (!savedAgenda || saving) return
    setDraftAgenda(cloneAgenda(savedAgenda))
    setDeletedIds([])
    setFeedbackError(false)
    setFeedback('Perubahan agenda yang belum disimpan dibatalkan. Daftar kembali ke data tersimpan terakhir.')
  }

  async function handleSaveAll() {
    if (!draftAgenda || !apiEnabled || saving || pendingCount === 0) return
    setSaving(true)
    setFeedback('')
    setFeedbackError(false)
    const allItems = draftAgenda.groups.flatMap((group) =>
      group.items.map((item) => ({ ...item, frequency: item.frequency || group.id }))
    )
    const toUpdate = allItems.filter((item) => item._draftState === 'edited')
    const toCreate = allItems.filter((item) => item._draftState === 'new')
    try {
      for (const id of deletedIds) {
        await deleteAdminAgenda(id)
      }
      for (const item of toUpdate) {
        await updateAdminAgenda(item.id, item)
      }
      for (const item of toCreate) {
        await createAdminAgenda(item)
      }
      await reloadAgenda()
      setFeedback('Seluruh perubahan agenda berhasil disimpan ke database.')
    } catch (cause) {
      await reloadAgenda().catch(() => {})
      setFeedbackError(true)
      setFeedback(`Sebagian atau seluruh perubahan gagal disimpan: ${cause.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-agenda">
      <header className="admin-agenda-heading">
        <div><h2>Agenda</h2><p>Kelola jadwal dan agenda masjid</p></div>
        <button ref={addButtonRef} className="admin-agenda-add" type="button" disabled={!apiEnabled || Boolean(error) || saving} title={apiEnabled ? 'Tambah agenda masjid' : 'Fitur tambah agenda belum tersedia'} onClick={(event) => openDialog('add', null, 'weekly', event)}><Plus size={16} aria-hidden="true" />Tambah Agenda</button>
      </header>
      {error ? <p className="admin-dashboard-state" role="alert">{error}</p> : !draftAgenda ? <p className="admin-dashboard-state" role="status">Memuat agenda masjid…</p> : (
        <>
          {draftAgenda.groups.some((group) => group.items.length) ? (
            <div className="admin-agenda-list" aria-describedby={!apiEnabled ? 'admin-agenda-note' : undefined}>
              {draftAgenda.groups.map((group) => (
                <section key={group.id} className="admin-agenda-group" aria-labelledby={`admin-agenda-${group.id}`}>
                  <h3 className="sr-only" id={`admin-agenda-${group.id}`}>{group.title}</h3>
                  {group.items.length ? <ul>{group.items.map((item) => (
                    <li key={item.id || item.name} className="admin-panel admin-agenda-card">
                      <span className="admin-agenda-icon"><CalendarDays size={20} aria-hidden="true" /></span>
                      <div className="admin-agenda-copy">
                        <h4>
                          {item.name}
                          {item._draftState === 'new' && <span className="admin-draft-badge admin-draft-badge--new">Draf baru</span>}
                          {item._draftState === 'edited' && <span className="admin-draft-badge">Diubah</span>}
                        </h4>
                        <div className="admin-agenda-details"><span><CalendarDays size={14} aria-hidden="true" /><span className="sr-only">Frekuensi: </span>{group.title}</span><span><Clock size={14} aria-hidden="true" /><span className="sr-only">Jadwal: </span>{item.schedule}</span></div>
                      </div>
                      <div className="admin-agenda-actions">
                        <button type="button" disabled={!apiEnabled || saving} aria-label={apiEnabled ? `Ubah agenda ${item.name}` : `Ubah agenda ${item.name} (belum tersedia)`} title={apiEnabled ? `Ubah agenda ${item.name}` : 'Fitur ubah agenda belum tersedia'} onClick={(event) => openDialog('edit', item, group.id, event)}><Pencil size={16} aria-hidden="true" /></button>
                        <button type="button" disabled={!apiEnabled || saving} aria-label={apiEnabled ? `Hapus agenda ${item.name}` : `Hapus agenda ${item.name} (belum tersedia)`} title={apiEnabled ? `Hapus agenda ${item.name}` : 'Fitur hapus agenda belum tersedia'} onClick={(event) => openDialog('delete', item, group.id, event)}><Trash2 size={16} aria-hidden="true" /></button>
                      </div>
                    </li>
                  ))}</ul> : <p className="admin-dashboard-state">Belum ada agenda pada kelompok ini.</p>}
                </section>
              ))}
              {!apiEnabled && <p id="admin-agenda-note" className="admin-agenda-note">Data contoh. Fitur tambah, ubah dan hapus agenda belum tersedia.</p>}
            </div>
          ) : <p className="admin-dashboard-state" role="status">Belum ada agenda kegiatan.</p>}
          <footer className="admin-content-footer">
            <div>
              <strong>Simpan perubahan agenda</strong>
              <p>
                {!apiEnabled
                  ? 'Mode simulasi: penyimpanan agenda hanya tersedia pada mode API.'
                  : pendingCount > 0
                    ? `${pendingCount} perubahan belum disimpan ke database. Klik Simpan Perubahan untuk menerapkan atau Batal untuk membatalkan.`
                    : 'Belum ada perubahan tertunda. Tambah, ubah, atau hapus agenda lalu klik Simpan Perubahan.'}
              </p>
            </div>
            <div className="admin-content-footer-actions">
              <button type="button" className="admin-content-footer-cancel" onClick={handleCancelAll} disabled={saving || pendingCount === 0}>Batal</button>
              <button type="button" className="admin-content-footer-save" onClick={handleSaveAll} disabled={!apiEnabled || saving || pendingCount === 0}>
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
      {apiEnabled && dialog && (
        <AgendaDialog
          {...dialog}
          draftAgenda={draftAgenda}
          onStage={handleStage}
          onClose={() => setDialog(null)}
          returnFocusRef={returnFocusRef}
          fallbackFocusRef={addButtonRef}
        />
      )}
    </div>
  )
}
