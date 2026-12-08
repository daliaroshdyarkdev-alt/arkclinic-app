import { useNavigate } from 'react-router-dom'
import { useApp } from '../lib/app.jsx'
import { Logo } from '../components/ui.jsx'
import { roleLabel } from '../components/Layout.jsx'

export default function Pick() {
  const { t, memberships, pickClinic, signOut, user, isAdmin, lang } = useApp()
  const nav = useNavigate()
  return (
    <div className="auth">
      <div className="auth-card">
        <Logo size={34} />
        {memberships.length === 0 ? (
          <>
            <h1>{t('No clinic yet')}</h1>
            <p className="muted">{t('Your login is not linked to an active clinic. Ask the clinic owner or ARKdev to add you.')}</p>
            <p className="muted small">{user?.email}</p>
          </>
        ) : (
          <>
            <h1>{t('Choose a clinic')}</h1>
            <div className="stack">
              {memberships.map((m) => (
                <button key={m.clinic_id} className="pick" onClick={() => { pickClinic(m.clinic_id); nav('/') }}>
                  <b>{(lang === 'ar' && m.clinic_name_ar) || m.clinic_name}</b>
                  <span>{t(roleLabel(m.role))}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {isAdmin && <button className="btn ghost" onClick={() => nav('/admin')}>{t('ARKdev admin')}</button>}
        <button className="link center" onClick={signOut}>{t('Sign out')}</button>
      </div>
    </div>
  )
}
