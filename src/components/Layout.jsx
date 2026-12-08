import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useApp } from '../lib/app.jsx'
import { Logo } from './ui.jsx'
import { cairoDate } from '../lib/format.js'

const ICONS = {
  dash: 'M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z',
  cal: 'M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2zm12 8H5v10h14z',
  users: 'M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 1a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm8 1c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4zm-8 .5C5.3 13.5 0 14.8 0 17.5V20h6v-3c0-1.3.6-2.5 2-3.5z',
  money: 'M3 6h18v12H3zm2 2v8h14V8zm7 1.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  chat: 'M4 4h16v12H7l-3 3zm4 5h8V7H8zm0 4h5v-2H8z',
  gear: 'M12 8a4 4 0 1 0 4 4 4 4 0 0 0-4-4zm8.9 5.5-2-.3-.6 1.5 1.2 1.6-1.9 1.9-1.6-1.2-1.5.6-.3 2h-2.6l-.3-2-1.5-.6-1.6 1.2-1.9-1.9 1.2-1.6-.6-1.5-2-.3v-2.6l2-.3.6-1.5-1.2-1.6 1.9-1.9 1.6 1.2 1.5-.6.3-2h2.6l.3 2 1.5.6 1.6-1.2 1.9 1.9-1.2 1.6.6 1.5 2 .3z',
  shield: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5z',
}
const Icon = ({ d }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={d} fill="currentColor" /></svg>

export default function Layout() {
  const { t, role, isAdmin, clinic, me, lang, setLang, signOut, memberships, name, membership } = useApp()
  const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const items = [
    ['/', 'Dashboard', 'dash', !!membership],
    ['/schedule', 'Schedule', 'cal', !!membership],
    ['/patients', 'Patients', 'users', !!membership],
    ['/finance', 'Finance', 'money', role === 'owner' || role === 'reception'],
    ['/messages', 'WhatsApp', 'chat', role === 'owner' || role === 'reception'],
    ['/settings', 'Clinic setup', 'gear', role === 'owner'],
    ['/admin', 'ARKdev admin', 'shield', isAdmin],
  ]
  const expires = membership?.subscription_expires_on
  const expiresSoon = expires && expires < cairoDate(new Date(Date.now() + 14 * 864e5))
  return (
    <div className={'shell' + (open ? ' nav-open' : '')}>
      <aside className="side">
        <div className="side-top"><Logo /></div>
        {clinic && <div className="side-clinic">{name(clinic)}</div>}
        <nav onClick={() => setOpen(false)}>
          {items.filter((i) => i[3]).map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}>
              <Icon d={ICONS[icon]} /><span>{t(label)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          {me && <div className="me"><b>{name(me, 'full_name')}</b><span>{t(roleLabel(role))}</span></div>}
          {memberships.length > 1 && <button className="link" onClick={() => nav('/pick')}>{t('Switch clinic')}</button>}
          <button className="link" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>
          <button className="link" onClick={signOut}>{t('Sign out')}</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
          <Logo size={24} />
        </header>
        {expiresSoon && <div className="banner">{t('Subscription ends on')} {expires}. {t('Contact ARKdev to renew.')}</div>}
        {clinic?.status === 'pending' && <div className="banner">{t('This clinic is waiting for ARKdev to verify its licence.')}</div>}
        <Outlet />
      </div>
    </div>
  )
}

export const roleLabel = (r) => ({ owner: 'Owner · doctor', doctor: 'Doctor', reception: 'Reception' }[r] || r)
