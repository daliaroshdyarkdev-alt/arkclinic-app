import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, friendlyError } from '../lib/supabase.js'
import { useApp } from '../lib/app.jsx'
import { Busy, Field, Logo } from '../components/ui.jsx'

export default function Login() {
  const { t, lang, setLang, notify } = useApp()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [forgot, setForgot] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    if (forgot) {
      const redirectTo = window.location.href.split('#')[0]
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })
      setBusy(false)
      if (error) return setErr(t(friendlyError(error)))
      notify(t('If this email has an account, a reset link is on its way.'))
      setForgot(false)
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setErr(t(friendlyError(error)))
  }

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-top">
          <Logo size={34} />
          <button className="link" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>
        </div>
        <h1>{forgot ? t('Reset your password') : t('Welcome back')}</h1>
        <p className="muted">{forgot ? t('We will email you a reset link.') : t('Sign in to your clinic.')}</p>
        <form onSubmit={submit} className="stack">
          <Field label={t('Email')}><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {!forgot && <Field label={t('Password')}><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
          {err && <div className="error">{err}</div>}
          <Busy busy={busy} className="btn primary big" type="submit">{forgot ? t('Send reset link') : t('Sign in')}</Busy>
        </form>
        <button className="link center" onClick={() => { setForgot(!forgot); setErr('') }}>{forgot ? t('Back to sign in') : t('Forgot password?')}</button>
      </div>
    </div>
  )
}

export function ResetPassword() {
  const { t, notify } = useApp()
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) return notify(t(friendlyError(error)), 'error')
    notify(t('Password updated.'))
    nav('/')
  }
  return (
    <div className="auth">
      <div className="auth-card">
        <Logo size={34} />
        <h1>{t('Choose a new password')}</h1>
        <form onSubmit={submit} className="stack">
          <Field label={t('New password')}><input type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Busy busy={busy} className="btn primary big" type="submit">{t('Save password')}</Busy>
        </form>
      </div>
    </div>
  )
}
