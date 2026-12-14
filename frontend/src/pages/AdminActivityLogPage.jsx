import { useEffect, useState } from 'react'
import { CalendarDays, Clock, Filter, KeyRound, Pencil, Plus, Receipt, Search, Shield, SlidersHorizontal, Trash2, UserRoundX } from 'lucide-react'
import CustomDatePicker from '../components/CustomDatePicker.jsx'
import CustomSelect from '../components/CustomSelect.jsx'
import { filterAdminActivities, getAdminActivityLog, groupAdminActivities } from '../services/adminActivityLogService.js'
import { dataSource } from '../utils/env.js'
import { formatReportDate, formatRupiah } from '../utils/reportFormatters.js'
import './AdminActivityLogPage.css'

const activityStyles = {
  edit: { icon: Pencil, color: 'amber' }, delete: { icon: Trash2, color: 'red' },
  add: { icon: Plus, color: 'green' }, account: { icon: Plus, color: 'green' },
  code: { icon: KeyRound, color: 'purple' }, print: { icon: Receipt, color: 'blue' },
  disable: { icon: UserRoundX, color: 'indigo' }, content: { icon: Plus, color: 'green' },
}

export default function AdminActivityLogPage() {
  const [activities, setActivities] = useState(null)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ admin: '', type: '', date: '', module: '', query: '' })
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getAdminActivityLog({ signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setActivities(data) })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [])

  function handleFilter(event) {
    const { name, value } = event.target
    setFilters((previous) => ({ ...previous, [name]: value }))
  }

  const source = activities || []
  const admins = [...new Set(source.map((activity) => activity.admin))]
  const types = [...new Map(source.map((activity) => [activity.type, activity.typeLabel]))]
  const modules = [...new Set(source.map((activity) => activity.module))]
  const visible = filterAdminActivities(source, filters)
  const groups = groupAdminActivities(visible)
  const activeFilterCount = [filters.admin, filters.type, filters.date, filters.module].filter(Boolean).length

  return (
    <div className="admin-activity">
      <header className="admin-activity-hero">
        <span className="admin-activity-hero-badge"><Shield size={14} aria-hidden="true" />RIWAYAT PERMANEN · TIDAK DAPAT DIHAPUS</span>
        <h2>Riwayat Aktivitas</h2>
        <p>{dataSource === 'mock' ? <>Data contoh aktivitas pengurus untuk meninjau konsep pencatatan<br className="admin-activity-desktop-break" /> perubahan yang tidak menyediakan fitur ubah/hapus riwayat.</> : <>Riwayat aktivitas perubahan data keuangan, konten, dan akun pengurus.</>}</p>
      </header>
      <section className="admin-panel admin-activity-filters" aria-labelledby="admin-activity-filters-title">
        <h3 id="admin-activity-filters-title"><Filter size={16} aria-hidden="true" />Filter Aktivitas</h3>
        <div className="admin-activity-search-row">
          <div className="admin-activity-search">
            <Search size={16} aria-hidden="true" />
            <label htmlFor="admin-activity-query" className="sr-only">Cari nama admin atau judul aktivitas</label>
            <input id="admin-activity-query" name="query" type="search" maxLength={160} autoComplete="off" placeholder="Cari aktivitas atau nama admin..." value={filters.query} onChange={handleFilter} disabled={!activities || Boolean(error)} />
          </div>
          <button
            type="button"
            className={`admin-activity-filter-toggle${activeFilterCount > 0 ? ' has-active-filter' : ''}`}
            aria-expanded={mobileFiltersOpen}
            aria-controls="admin-activity-filter-grid"
            onClick={() => setMobileFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Filter</span>
            {activeFilterCount > 0 && <span className="admin-activity-filter-dot" aria-label={`${activeFilterCount} filter aktif`} />}
          </button>
        </div>
        <div id="admin-activity-filter-grid" className={`admin-activity-filter-grid${mobileFiltersOpen ? ' is-open' : ''}`}>
          <div>
            <label htmlFor="admin-activity-admin">Nama Admin</label>
            <CustomSelect
              id="admin-activity-admin"
              name="admin"
              value={filters.admin}
              placeholder="Semua admin"
              ariaLabel="Nama Admin"
              disabled={!activities || Boolean(error)}
              options={[{ value: '', label: 'Semua admin' }, ...admins.map((admin) => ({ value: admin, label: admin }))]}
              onChange={(value) => setFilters((previous) => ({ ...previous, admin: value }))}
            />
          </div>
          <div>
            <label htmlFor="admin-activity-type">Jenis Aktivitas</label>
            <CustomSelect
              id="admin-activity-type"
              name="type"
              value={filters.type}
              placeholder="Semua aktivitas"
              ariaLabel="Jenis Aktivitas"
              disabled={!activities || Boolean(error)}
              options={[{ value: '', label: 'Semua aktivitas' }, ...types.map(([type, label]) => ({ value: type, label }))]}
              onChange={(value) => setFilters((previous) => ({ ...previous, type: value }))}
            />
          </div>
          <div>
            <label htmlFor="admin-activity-date">Tanggal</label>
            <CustomDatePicker
              id="admin-activity-date"
              name="date"
              value={filters.date}
              placeholder="Semua tanggal"
              ariaLabel="Tanggal aktivitas"
              clearable
              disabled={!activities || Boolean(error)}
              onChange={(value) => setFilters((previous) => ({ ...previous, date: value }))}
            />
          </div>
          <div>
            <label htmlFor="admin-activity-module">Modul</label>
            <CustomSelect
              id="admin-activity-module"
              name="module"
              value={filters.module}
              placeholder="Semua modul"
              ariaLabel="Modul"
              disabled={!activities || Boolean(error)}
              options={[{ value: '', label: 'Semua modul' }, ...modules.map((module) => ({ value: module, label: module }))]}
              onChange={(value) => setFilters((previous) => ({ ...previous, module: value }))}
            />
          </div>
        </div>
      </section>
      {dataSource === 'mock' && <aside className="admin-activity-system"><span><Shield size={22} aria-hidden="true" /></span><div><h3>Sistem Riwayat Permanen</h3><p>Konsep riwayat tanpa fitur ubah/hapus log. Saat ini hanya data contoh; integritas dan kelengkapan pencatatan belum ditegakkan.</p></div></aside>}
      {error ? <p className="admin-dashboard-state" role="alert">{error}</p> : !activities ? <p className="admin-dashboard-state" role="status">Memuat riwayat aktivitas…</p> : groups.length ? (
        <div className="admin-activity-timeline" aria-label="Timeline riwayat aktivitas">
          {groups.map((group) => <section key={group.date} className="admin-activity-date-group" aria-labelledby={`admin-activity-day-${group.date}`}>
            <div className="admin-activity-day-heading"><h3 id={`admin-activity-day-${group.date}`}><span><CalendarDays size={16} aria-hidden="true" /></span><time dateTime={group.date}>{formatReportDate(group.date)}</time></h3><i aria-hidden="true" /><span>{group.items.length} aktivitas</span></div>
            <ol className="admin-activity-events">{group.items.map((activity) => {
              const { icon: Icon, color } = activityStyles[activity.type] || activityStyles.add
              const adminName = activity.admin || 'Pengurus'
              const details = activity.details || []
              return <li className={`admin-activity-event admin-activity-event--${color}`} key={activity.id}>
                <span className="admin-activity-marker"><Icon size={18} aria-hidden="true" /></span>
                <article className="admin-panel admin-activity-card">
                  <header><div className="admin-activity-author"><span className="admin-activity-avatar" aria-hidden="true">{adminName.split(' ').map((part) => part[0]).join('')}</span><div><strong>{adminName}</strong><p><Clock size={12} aria-hidden="true" /><time dateTime={`${activity.date}T${activity.time}`}>{formatReportDate(activity.date)}, {activity.time}</time></p></div></div><div className="admin-activity-tags"><span className="admin-activity-type">{activity.typeLabel}</span><span className="admin-activity-module">{activity.module}</span></div></header>
                  <div className="admin-activity-body">
                    <h4><strong>{adminName}</strong> {activity.title}</h4>
                    {details.length > 0 && <dl className="admin-activity-details">{details.map((detail) => <div className={`admin-activity-detail${detail.tone ? ` admin-activity-detail--${detail.tone}` : ''}`} key={detail.label}><dt>{detail.label}:</dt><dd>{detail.tone === 'old' ? <del>{formatRupiah(detail.value)}</del> : detail.format === 'money' ? formatRupiah(detail.value) : detail.value}</dd></div>)}</dl>}
                  </div>
                </article>
              </li>
            })}</ol>
          </section>)}
        </div>
      ) : <p className="admin-dashboard-state" role="status">Tidak ada aktivitas yang sesuai. Sesuaikan filter atau kata pencarian.</p>}
      {activities && <p className="sr-only" role="status">{visible.length} aktivitas dalam {groups.length} kelompok tanggal.</p>}
    </div>
  )
}
