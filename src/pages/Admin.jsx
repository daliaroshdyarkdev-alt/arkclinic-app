import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q, createLogin } from '../lib/supabase.js'
import { cairoDate, egp, fmtDate, toPiasters, addDays } from '../lib/format.js'
import { Busy, Empty, Field, METHODS, MethodLabel, Modal, Spinner, Status } from '../components/ui.jsx'
import { StaffTab } from './Settings.jsx'

export default function Admin() {
  const { t, lang } = useApp()
  const nav = useNavigate()
  const [adding, setAdding] = useState(false)
  const [rows, reload] = useLoad(async () => {
    const clinics = await q(supabase.from('clinics').select('*').order('created_at', { ascending: false }))
    const staff = clinics.length ? await q(supabase.from('staff').select('clinic_id, full_name, role, active').in('clinic_id', clinics.map((c) => c.id))) : []
    return clinics.map((c) => ({ ...c, owner: staff.find((s) => s.clinic_id === c.id && s.role === 'owner'), team: staff.filter((s) => s.clinic_id === c.id && s.active).length }))
  }, [])
  const today = cairoDate()
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('ARKdev admin')}</h1><p className="muted">{t('Clinics, licences and subscriptions. No access to medical records.')}</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}>{t('Add clinic')}</button>
      </div>
      <div className="card">
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{t('No clinics yet.')}</Empty> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('Clinic')}</th><th>{t('Owner')}</th><th>{t('Team')}</th><th>{t('Licence')}</th><th>{t('Subscription until')}</th><th>{t('Status')}</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => nav(`/admin/clinic/${c.id}`)}>
                <td><Link to={`/admin/clinic/${c.id}`}><b>{c.name}</b></Link><div className="muted small">{c.specialty}</div></td>
                <td>{c.owner?.full_name || '—'}</td>
                <td>{c.team}</td>
                <td>{c.license_verified ? <span className="ok">{t('Verified')}</span> : <span className="due">{t('Not verified')}</span>}</td>
                <td className={'num ' + (c.subscription_expires_on && c.subscription_expires_on < today ? 'due' : '')}>{c.subscription_expires_on ? fmtDate(c.subscription_expires_on, lang) : '—'}</td>
                <td><Status value={c.status} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {adding && <NewClinicModal onClose={() => setAdding(false)} onSaved={(id) => nav(`/admin/clinic/${id}`)} />}
    </div>
  )
}

function NewClinicModal({ onClose, onSaved }) {
  const { t, fail, notify, reloadAccess } = useApp()
  const [v, setV] = useState({ name: '', name_ar: '', specialty: 'physiotherapy', phone: '', license_no: '', owner_name: '', owner_email: '', owner_phone: '', owner_license: '', password: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      const uid = await createLogin(v.owner_email.trim(), v.password, null)
      const clinic = await q(supabase.from('clinics').insert({
        name: v.name, name_ar: v.name_ar || null, specialty: v.specialty, phone: v.phone || null, license_no: v.license_no || null, status: 'pending',
        working_hours: { sat: ['12:00', '21:00'], sun: ['12:00', '21:00'], mon: ['12:00', '21:00'], tue: ['12:00', '21:00'], wed: ['12:00', '21:00'], thu: ['12:00', '18:00'], fri: null },
      }).select().single())
      await q(supabase.from('staff').insert({
        clinic_id: clinic.id, user_id: uid, full_name: v.owner_name, role: 'owner', email: v.owner_email.trim(),
        phone: v.owner_phone || null, license_no: v.owner_license || null, can_prescribe: true,
      }))
      notify(t('Clinic created. Verify the licences, then activate it.'))
      await reloadAccess()
      onSaved(clinic.id)
    } catch (err) { fail(err) }
    setBusy(false)
  }
  return (
    <Modal title={t('Add clinic')} onClose={onClose} wide>
      <form onSubmit={save} className="grid2">
        <h4 className="wide">{t('Clinic')}</h4>
        <Field label={t('Clinic name (English)')}><input value={v.name} onChange={set('name')} required autoFocus /></Field>
        <Field label={t('Clinic name (Arabic)')}><input value={v.name_ar} onChange={set('name_ar')} dir="rtl" /></Field>
        <Field label={t('Specialty')}><input value={v.specialty} onChange={set('specialty')} required /></Field>
        <Field label={t('Phone')}><input value={v.phone} onChange={set('phone')} /></Field>
        <Field label={t('Clinic licence number')}><input value={v.license_no} onChange={set('license_no')} /></Field>
        <h4 className="wide">{t('Owner (must be a doctor)')}</h4>
        <Field label={t('Full name')}><input value={v.owner_name} onChange={set('owner_name')} required /></Field>
        <Field label={t('Medical licence number')}><input value={v.owner_license} onChange={set('owner_license')} required /></Field>
        <Field label={t('Email')}><input type="email" value={v.owner_email} onChange={set('owner_email')} required autoComplete="off" /></Field>
        <Field label={t('Phone')}><input value={v.owner_phone} onChange={set('owner_phone')} /></Field>
        <Field label={t('Temporary password')} wide hint={t('At least 8 characters. Share it with the owner privately.')}>
          <input type="text" minLength={8} value={v.password} onChange={set('password')} required autoComplete="new-password" />
        </Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><Busy busy={busy} className="btn primary">{t('Create clinic')}</Busy></div>
      </form>
    </Modal>
  )
}

export function AdminClinic() {
  const { id } = useParams()
  const { t, lang, fail, notify, me, user } = useApp()
  const [c, reload] = useLoad(() => q(supabase.from('clinics').select('*').eq('id', id).single()), [id])
  const [pays, reloadPays] = useLoad(() => q(supabase.from('subscription_payments').select('*').eq('clinic_id', id).order('paid_on', { ascending: false })), [id])
  const [v, setV] = useState(null)
  const [payModal, setPayModal] = useState(false)
  useEffect(() => { if (c) setV(c) }, [c])
  if (!v) return <div className="page"><Spinner /></div>
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  async function save(e) {
    e?.preventDefault()
    try {
      await q(supabase.from('clinics').update({
        name: v.name, name_ar: v.name_ar || null, specialty: v.specialty, license_no: v.license_no || null,
        license_verified: v.license_verified, status: v.status, subscription_expires_on: v.subscription_expires_on || null,
      }).eq('id', id))
      notify(t('Saved.')); reload()
    } catch (err) { fail(err) }
  }
  return (
    <div className="page">
      <div className="page-head">
        <div><div className="muted small"><Link to="/admin">{t('ARKdev admin')}</Link></div><h1>{c.name} <Status value={c.status} /></h1></div>
      </div>
      <form className="card grid4" onSubmit={save}>
        <Field label={t('Clinic name')}><input value={v.name} onChange={set('name')} /></Field>
        <Field label={t('Specialty')}><input value={v.specialty || ''} onChange={set('specialty')} /></Field>
        <Field label={t('Clinic licence number')}><input value={v.license_no || ''} onChange={set('license_no')} /></Field>
        <label className="check"><input type="checkbox" checked={!!v.license_verified} onChange={set('license_verified')} /> {t('Licence verified')}</label>
        <Field label={t('Status')}>
          <select value={v.status} onChange={set('status')}>
            <option value="pending">{t('Pending')}</option><option value="active">{t('Active')}</option><option value="suspended">{t('Suspended')}</option>
          </select>
        </Field>
        <Field label={t('Subscription until')}><input type="date" value={v.subscription_expires_on || ''} onChange={set('subscription_expires_on')} /></Field>
        <div className="actions wide"><button className="btn primary">{t('Save')}</button></div>
      </form>
      {v.status === 'suspended' && <div className="banner">{t('Suspended: nobody at this clinic can sign in to its data.')}</div>}

      <StaffTab clinicIdOverride={id} admin />

      <div className="card">
        <div className="card-head"><h3>{t('Subscription payments')}</h3><button className="btn small" onClick={() => setPayModal(true)}>{t('Record payment')}</button></div>
        {!pays ? <Spinner /> : pays.length === 0 ? <p className="muted">{t('No payments recorded.')}</p> : (
          <table className="table"><tbody>{pays.map((p) => (
            <tr key={p.id}><td className="num">{fmtDate(p.paid_on, lang)}</td><td><MethodLabel m={p.method} /></td><td>{p.note}</td><td>{t('until')} {p.covers_until ? fmtDate(p.covers_until, lang) : '—'}</td><td className="num end">{egp(p.amount_piasters, lang)}</td></tr>
          ))}</tbody></table>
        )}
      </div>
      {payModal && <SubPayModal clinic={c} onClose={() => setPayModal(false)} onSaved={() => { setPayModal(false); reloadPays(); reload() }} />}
    </div>
  )
}

function SubPayModal({ clinic, onClose, onSaved }) {
  const { t, fail, user } = useApp()
  const start = clinic.subscription_expires_on && clinic.subscription_expires_on > cairoDate() ? clinic.subscription_expires_on : cairoDate()
  const [v, setV] = useState({ amount: '', method: 'bank_transfer', paid_on: cairoDate(), covers_until: addDays(start, 365), note: '' })
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  async function save(e) {
    e.preventDefault()
    try {
      await q(supabase.from('subscription_payments').insert({
        clinic_id: clinic.id, amount_piasters: toPiasters(v.amount), method: v.method, paid_on: v.paid_on, covers_until: v.covers_until, note: v.note || null, recorded_by: user.id,
      }))
      await q(supabase.from('clinics').update({ subscription_expires_on: v.covers_until }).eq('id', clinic.id))
      onSaved()
    } catch (err) { fail(err) }
  }
  return (
    <Modal title={t('Record subscription payment')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Amount (EGP)')}><input type="number" min="1" step="0.01" value={v.amount} onChange={set('amount')} required autoFocus /></Field>
        <Field label={t('Payment method')}><select value={v.method} onChange={set('method')}>{METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></Field>
        <Field label={t('Paid on')}><input type="date" value={v.paid_on} onChange={set('paid_on')} required /></Field>
        <Field label={t('Subscription until')}><input type="date" value={v.covers_until} onChange={set('covers_until')} required /></Field>
        <Field label={t('Note')} wide><input value={v.note} onChange={set('note')} /></Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn primary">{t('Save')}</button></div>
      </form>
    </Modal>
  )
}
