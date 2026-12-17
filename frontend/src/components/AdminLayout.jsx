import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Menu, LogOut, Receipt, X } from 'lucide-react'
import { getAdminSession, logoutAdmin } from '../services/adminAuthService.js'
import { deleteApiAdminCategory, deleteMockAdminCategory, saveApiAdminCategory, saveMockAdminCategory } from '../services/adminCategoryService.js'
import { getAdminDashboard } from '../services/adminDashboardService.js'
import { getAdminFinanceReport } from '../services/adminFinanceReportService.js'
import { getAdminTransfers } from '../services/adminTransferService.js'
import { listAdminInfaqConfirmations } from '../services/infaqConfirmationService.js'
import { addMockAdminTransaction, createApiAdminTransaction, deleteApiAdminTransaction, deleteMockAdminTransaction, editMockAdminTransaction, updateApiAdminTransaction } from '../services/adminTransactionService.js'
import { adminMobileBottomNav, adminNavigation, getVisibleAdminNavigation } from '../utils/adminNavigation.js'
import { dataSource } from '../utils/env.js'
import AdminHeaderActions from './AdminHeaderActions.jsx'
import './AdminLayout.css'

const buildInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'PG'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export default function AdminLayout() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const transactionPage = pathname.startsWith('/admin/laporan/transaksi/')
  const downloadPage = pathname.startsWith('/admin/laporan/unduh')
  const transferPage = pathname.startsWith('/admin/kelola-dana/transfer/')
  const matchedNavPath = transactionPage || downloadPage
    ? '/admin/laporan'
    : transferPage
      ? '/admin/kelola-dana'
      : pathname.replace(/\/$/, '')
  const currentPage = adminNavigation.flatMap((group) => group.items).find((item) => item.to === matchedNavPath)
  const title = transactionPage
    ? 'Transaksi'
    : transferPage
      ? 'Detail Transfer Dana'
      : downloadPage
        ? (pathname.includes('/pratinjau') ? 'Pratinjau & Unduh Laporan' : 'Pengaturan Unduhan')
        : currentPage?.title || currentPage?.label || 'Dashboard Keuangan'
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState('')
  const [reportView, setReportView] = useState(null)
  const [reportDownload, setReportDownload] = useState(null)
  const [donationDraft, setDonationDraft] = useState(null)
  const [receiptBanner, setReceiptBanner] = useState(null)
  const [pendingInfaqCount, setPendingInfaqCount] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef(null)
  const navigationPanel = useRef(null)
  const navigateRef = useRef(navigate)

  useEffect(() => {
    navigateRef.current = navigate
  }, [navigate])

  const loadWorkspace = useCallback(async ({ signal } = {}) => {
    if (dataSource === 'mock') {
      return getAdminDashboard({ signal })
    }
    const [summary, report, sessionUser, transfers, infaqSummary] = await Promise.all([
      getAdminDashboard({ signal }),
      getAdminFinanceReport({ signal }),
      getAdminSession({ signal }),
      getAdminTransfers({ signal }),
      listAdminInfaqConfirmations({ status: 'menunggu' }, { signal }).catch(() => ({ pendingCount: 0 })),
    ])
    const account = sessionUser
      ? { name: sessionUser.name, email: sessionUser.email, role: sessionUser.role, initials: buildInitials(sessionUser.name) }
      : summary.account
    return {
      ...summary,
      account,
      apiTransactions: report.transactions,
      apiTransfers: transfers,
      apiCoverage: report.coverage,
      historicalTransactionCount: report.historicalTransactionCount,
      pendingInfaqCount: Number(infaqSummary?.pendingCount ?? 0),
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadWorkspace({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setDashboard(data)
          setPendingInfaqCount(Number(data?.pendingInfaqCount ?? 0))
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted) return
        if (cause?.status === 401) {
          navigateRef.current('/admin/login', { replace: true, state: { message: cause.message } })
          return
        }
        setError(cause.message)
      })
    return () => controller.abort()
  }, [loadWorkspace])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  useEffect(() => {
    if (!menuOpen) return
    const trigger = menuButton.current
    const isMobile = window.matchMedia('(max-width: 1023px)').matches
    if (isMobile) navigationPanel.current?.querySelector('a[aria-current="page"]')?.focus({ preventScroll: true })
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        trigger?.focus()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      if (isMobile && trigger?.isConnected) trigger.focus()
    }
  }, [menuOpen])

  async function saveCategory(values, id) {
    if (dataSource === 'mock') {
      setDashboard(saveMockAdminCategory(dashboard, values, id))
      return
    }
    await saveApiAdminCategory(values, id)
    setDashboard(await loadWorkspace())
  }

  async function deleteCategory(id) {
    if (dataSource === 'mock') {
      setDashboard(deleteMockAdminCategory(dashboard, id))
      return
    }
    await deleteApiAdminCategory(id)
    setDashboard(await loadWorkspace())
  }

  async function addTransaction(values, type) {
    if (dataSource === 'mock') {
      setDashboard((previous) => addMockAdminTransaction(previous, values, type))
      return null
    }
    const created = await createApiAdminTransaction(values, type)
    setDashboard(await loadWorkspace())
    if (created?.receipt?.id) {
      setReceiptBanner({ id: created.receipt.id, number: created.receipt.number, type: created.type || type })
    } else {
      setReceiptBanner(null)
    }
    return created
  }

  async function editTransaction(id, values, type) {
    if (dataSource === 'mock') {
      setDashboard(editMockAdminTransaction(dashboard, id, values))
      return
    }
    await updateApiAdminTransaction(id, values, type)
    setDashboard(await loadWorkspace())
  }

  async function deleteTransaction(id) {
    if (dataSource === 'mock') {
      setDashboard(deleteMockAdminTransaction(dashboard, id))
      return
    }
    await deleteApiAdminTransaction(id)
    setDashboard(await loadWorkspace())
  }

  // Memuat ulang ringkasan saldo setelah perubahan di luar transaksi (misalnya transfer dana); mode mock memakai snapshot tetap.
  async function reloadWorkspace() {
    if (dataSource === 'mock') return
    const next = await loadWorkspace()
    setDashboard(next)
    setPendingInfaqCount(Number(next?.pendingInfaqCount ?? 0))
  }

  async function handleLogout() {
    if (dataSource !== 'mock') {
      try { await logoutAdmin() } catch { /* tetap arahkan ke login */ }
    }
    navigate('/admin/login')
  }

  const account = dashboard?.account
  const visibleNavigation = getVisibleAdminNavigation(account?.role)
  const showReceiptBanner = Boolean(receiptBanner && !pathname.startsWith('/admin/kwitansi'))

  return (
    <div className="admin-shell">
      <a className="admin-skip-link" href="#admin-content">Lewati navigasi</a>
      <button
        type="button"
        className={`admin-sidebar-backdrop${menuOpen ? ' admin-sidebar-backdrop--open' : ''}`}
        aria-label="Tutup menu admin"
        aria-hidden={!menuOpen}
        tabIndex={-1}
        onClick={() => setMenuOpen(false)}
      />
      <aside id="admin-navigation" ref={navigationPanel} className={`admin-sidebar${menuOpen ? ' admin-sidebar--open' : ''}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== menuButton.current) setMenuOpen(false) }}>
        <div className="admin-sidebar-brand"><img src={`${import.meta.env.BASE_URL}assets/masjid-logo.webp`} alt="Masjid Al-Hidayah" width="640" height="191" /></div>
        <nav className="admin-navigation" aria-label="Navigasi admin">
          {visibleNavigation.map((group) => <div className="admin-nav-group" key={group.label}>
            <p>{group.label}</p>
            {group.items.map(({ label, icon: Icon, to, badgeKey }) => {
              const badgeCount = badgeKey === 'pendingInfaqCount' ? pendingInfaqCount : 0
              return to
                ? (
                  <NavLink className="admin-nav-link" key={label} to={to} onClick={() => setMenuOpen(false)}>
                    <Icon size={18} aria-hidden="true" />
                    <span className="admin-nav-label">{label}</span>
                    {badgeCount > 0 && (
                      <span className="admin-nav-badge" aria-label={`${badgeCount} menunggu verifikasi`}>
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </NavLink>
                )
                : <button className="admin-nav-link" key={label} type="button" disabled title={`${label} belum tersedia`}><Icon size={18} aria-hidden="true" />{label}</button>
            })}
          </div>)}
        </nav>
        <div className="admin-account">
          <span className="admin-avatar" aria-hidden="true">{account?.initials || '—'}</span>
          <div><strong>{account?.name || 'Pengurus'}</strong><span>{account?.email || (dataSource === 'mock' ? 'Akun contoh' : 'Mode API')}</span></div>
          <button type="button" aria-label="Keluar — kembali ke halaman Masuk" title={dataSource === 'mock' ? 'Kembali ke halaman Masuk · Autentikasi masih stub, belum ada sesi nyata' : 'Keluar dan kembali ke halaman Masuk'} onClick={handleLogout}><LogOut size={18} aria-hidden="true" /></button>
        </div>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <button className="admin-menu-toggle" type="button" ref={menuButton} aria-expanded={menuOpen} aria-controls="admin-navigation" aria-label={menuOpen ? 'Tutup menu admin' : 'Buka menu admin'} onClick={() => setMenuOpen((previous) => !previous)}>{menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}</button>
          <h1>{title}</h1>
          <AdminHeaderActions key={pathname} account={account} dashboard={dashboard} onOpen={() => setMenuOpen(false)} />
        </header>
        <main id="admin-content" className="admin-content" tabIndex={-1}>
          {showReceiptBanner && (
            <div className="admin-receipt-global-banner" role="status">
              <Receipt size={18} aria-hidden="true" />
              <p>
                {receiptBanner.type === 'expense' ? 'Pengeluaran' : 'Pemasukan'} berhasil disimpan dan <strong>Kwitansi No. {receiptBanner.number}</strong> telah diterbitkan.
              </p>
              <div className="admin-receipt-global-actions">
                <Link
                  className="admin-receipt-global-link"
                  to={`/admin/kwitansi?receipt=${encodeURIComponent(receiptBanner.id)}`}
                  onClick={() => setReceiptBanner(null)}
                >
                  Lihat &amp; Unduh Kwitansi
                </Link>
                <button
                  type="button"
                  className="admin-receipt-global-close"
                  aria-label="Tutup notifikasi kwitansi"
                  onClick={() => setReceiptBanner(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
          <Outlet context={{ dashboard, error, saveCategory, deleteCategory, addTransaction, editTransaction, deleteTransaction, reloadWorkspace, pendingInfaqCount, setPendingInfaqCount, reportView, setReportView, reportDownload, setReportDownload, donationDraft, setDonationDraft }} />
        </main>
      </div>
      <nav className="admin-bottom-nav" aria-label="Navigasi cepat admin">
        {adminMobileBottomNav.map(({ label, ariaLabel, icon: Icon, to, badgeKey, strokeWidth = 1.9 }) => {
          const badgeCount = badgeKey === 'pendingInfaqCount' ? pendingInfaqCount : 0
          return (
            <NavLink
              key={to}
              to={to}
              aria-label={ariaLabel}
              className="admin-bottom-nav-item"
              onClick={() => setMenuOpen(false)}
            >
              <span className="admin-bottom-nav-icon">
                <Icon size={20} strokeWidth={strokeWidth} aria-hidden="true" />
                {badgeCount > 0 && (
                  <span className="admin-bottom-nav-badge" aria-label={`${badgeCount} menunggu verifikasi`}>
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </span>
              <span className="admin-bottom-nav-label">{label}</span>
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
