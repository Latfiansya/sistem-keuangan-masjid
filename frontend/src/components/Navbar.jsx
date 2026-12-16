import { useEffect, useRef, useState } from 'react'
import { Building2, CalendarDays, Home, Menu, Phone, X } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router'

const NAV_ITEMS = [
  { to: '/', label: 'Beranda', end: true, icon: Home },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/profil', label: 'Profil Masjid', icon: Building2 },
  { to: '/kontak', label: 'Kontak', icon: Phone },
]

export default function Navbar({ logoSrc = null }) {
  const [openedPath, setOpenedPath] = useState(null)
  const { pathname } = useLocation()
  const menuOpen = openedPath === pathname
  const closeMenu = () => setOpenedPath(null)
  const navigation = useRef(null)
  const toggle = useRef(null)

  useEffect(() => {
    if (!menuOpen) return
    function closeOutside(event) {
      if (!navigation.current?.contains(event.target)) setOpenedPath(null)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [menuOpen])

  function handleKeyDown(event) {
    if (event.key !== 'Escape' || !menuOpen) return
    event.preventDefault()
    closeMenu()
    toggle.current?.focus()
  }

  return (
    <header className="public-header">
      <nav ref={navigation} className="navbar" aria-label="Navigasi utama" onKeyDown={handleKeyDown} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) closeMenu() }}>
        <Link to="/" className="brand" aria-label="Masjid Al-Hidayah — Beranda" onClick={closeMenu}>
          <img src={logoSrc || '/assets/masjid-logo.webp'} width="640" height="191" alt="Masjid Al-Hidayah" />
        </Link>
        <button ref={toggle} type="button" className="nav-toggle" aria-expanded={menuOpen} aria-controls="public-navigation" aria-label={menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'} onClick={() => setOpenedPath((previous) => (previous === pathname ? null : pathname))}>
          {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          <span className="sr-only">Menu</span>
        </button>
        <div id="public-navigation" className={`nav-links${menuOpen ? ' is-open' : ''}`}>
          {NAV_ITEMS.map(({ to, label, end, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} onClick={closeMenu} className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}>
              <Icon size={16} className="nav-link-icon" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </header>
  )
}
