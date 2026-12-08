import { useEffect, useState } from 'react'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q, createLogin } from '../lib/supabase.js'
import { egp, fmtDateTime, toPiasters, cairoToISO } from '../lib/format.js'
import { Busy, Empty, Field, Modal, Spinner, Tabs } from '../components/ui.jsx'
import { KINDS } from '../components/WhatsApp.jsx'
import { roleLabel } from '../components/Layout.jsx'

export const DAYS = [['sat', 6, 'Saturday'], ['sun', 0, 'Sunday'], ['mon', 1, 'Monday'], ['tue', 2, 'Tuesday'], ['wed', 3, 'Wednesday'], ['thu', 4, 'Thursday'], ['fri', 5, 'Friday']]

export default function Settings() {
  const { t } = useApp()
  const [tab, setTab] = useState('clinic')
  return (
    <div className="page">
      <div className="page-head"><div><h1>{t('Clinic setup')}</h1><p className="muted">{t('Details, team, services and hours.')}</p></div></div>
      <Tabs value={tab} onChange={setTab} tabs={[
        ['clinic', t('Clinic')], ['staff', t('Team')], ['services', t('Services')], ['hours', t('Doctor hours')],
        ['money', t('Expense categories')], ['templates', t('WhatsApp texts')], ['data', t('Data & history')],
      ]} />
      {tab === 'clinic' && <ClinicTab />}
      {tab === 'staff' && <StaffTab />}
      {tab === 'services' && <ServicesTab />}
      {tab === 'hours' && <HoursTab />}
      {tab === 'money' && <CategoriesTab />}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'data' && <DataTab />}
    </div>
  )
}

function ClinicTab() {
  const { t, clinic, reloadClinic, fail, notify, clinicId } = useApp()
  const [v, setV] = useState(clinic)
  const [busy, setBusy] = useState(false)
  const [logoUrl, setLogoUrl] = useState(null)
  useEffect(() => { setV(clinic) }, [clinic])
  useEffect(() => {
    if (clinic?.logo_path) supabase.storage.from('clinic-files').createSignedUrl(clinic.logo_path, 3600).then(({ data }) => setLogoUrl(data?.signedUrl))
  }, [clinic?.logo_path])
  if (!v) return <Spinner />
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const hours = v.working_hours || {}
  const setHours = (d, i, val) => setV({ ...v, working_hours: { ...hours, [d]: i === null ? (hours[d] ? null : ['12:00', '21:00']) : Object.assign([...(hours[d] || ['12:00', '21:00'])], { [i]: val }) } })

  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      const fields = ['name', 'name_ar', 'specialty', 'phone', 'whatsapp_phone', 'address', 'address_ar', 'map_url', 'latitude', 'longitude', 'working_hours']
      await q(supabase.from('clinics').update(Object.fromEntries(fields.map((f) => [f, v[f] === '' ? null : v[f]]))).eq('id', clinicId))
      await reloadClinic(); notify(t('Saved.'))
    } catch (err) { fail(err) }
    setBusy(false)
  }
  async function uploadLogo(e) {
    const f = e.target.files?.[0]; if (!f) return
    try {
      const path = `${clinicId}/logo/${Date.now()}_${f.name.replace(/[^\w.\-]+/g, '_')}`
      const { error } = await supabase.storage.from('clinic-files').upload(path, f, { contentType: f.type })
      if (error) throw error
      await q(supabase.from('clinics').update({ logo_path: path }).eq('id', clinicId))
      await reloadClinic(); notify(t('Logo updated.'))
    } catch (err) { fail(err) }
  }
  function useMyLocation() {
    navigator.geolocation?.getCurrentPosition((p) => setV({ ...v, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6), map_url: `https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}` }))
  }
  return (
    <form className="card grid2" onSubmit={save}>
      <div className="field wide logo-row">
        {logoUrl ? <img src={logoUrl} alt="" className="clinic-logo" /> : <div className="clinic-logo empty-logo">{(v.name || '?')[0]}</div>}
        <label className="btn small">{t('Upload logo')}<input type="file" hidden accept="image/*" onChange={uploadLogo} /></label>
      </div>
      <Field label={t('Clinic name (English)')}><input value={v.name || ''} onChange={set('name')} required /></Field>
      <Field label={t('Clinic name (Arabic)')}><input value={v.name_ar || ''} onChange={set('name_ar')} dir="rtl" /></Field>
      <Field label={t('Specialty')}><input value={v.specialty || ''} onChange={set('specialty')} /></Field>
      <Field label={t('Phone')}><input value={v.phone || ''} onChange={set('phone')} /></Field>
      <Field label={t('WhatsApp business number')}><input value={v.whatsapp_phone || ''} onChange={set('whatsapp_phone')} placeholder="2010xxxxxxxx" /></Field>
      <Field label={t('Address (English)')} wide><input value={v.address || ''} onChange={set('address')} /></Field>
      <Field label={t('Address (Arabic)')} wide><input value={v.address_ar || ''} onChange={set('address_ar')} dir="rtl" /></Field>
      <Field label={t('Map link')} wide hint={<><button type="button" className="link" onClick={useMyLocation}>{t('Use my current location')}</button>{v.map_url && <> · <a href={v.map_url} target="_blank" rel="noreferrer">{t('Open map')}</a></>}</>}>
        <input value={v.map_url || ''} onChange={set('map_url')} placeholder="https://maps.google.com/?q=…" />
      </Field>
      <Field label={t('Latitude')}><input value={v.latitude ?? ''} onChange={set('latitude')} /></Field>
      <Field label={t('Longitude')}><input value={v.longitude ?? ''} onChange={set('longitude')} /></Field>
      <div className="field wide">
        <span className="field-label">{t('Clinic opening hours')}</span>
        <div className="hours">
          {DAYS.map(([d, , label]) => (
            <div key={d} className="hours-row">
              <label className="check"><input type="checkbox" checked={!!hours[d]} onChange={() => setHours(d, null)} /> {t(label)}</label>
              {hours[d] ? <><input type="time" value={hours[d][0]} onChange={(e) => setHours(d, 0, e.target.value)} /><span>–</span><input type="time" value={hours[d][1]} onChange={(e) => setHours(d, 1, e.target.value)} /></> : <span className="muted">{t('Closed')}</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="field wide muted small">{t('Licence')}: {v.license_no || '—'} · {v.license_verified ? t('verified by ARKdev') : t('not verified yet')} · {t('Subscription until')} {v.subscription_expires_on || '—'}</div>
      <div className="actions wide"><Busy busy={busy} className="btn primary">{t('Save')}</Busy></div>
    </form>
  )
}

export function StaffTab({ clinicIdOverride, admin }) {
  const app = useApp()
  const { t, name, fail, notify } = app
  const clinicId = clinicIdOverride || app.clinicId
  const [rows, reload] = useLoad(() => q(supabase.from('staff').select('*').eq('clinic_id', clinicId).order('role').order('full_name')), [clinicId])
  const [edit, setEdit] = useState(null)
  const [login, setLogin] = useState(null)
  const after = () => { setEdit(null); setLogin(null); reload(); if (!admin) app.reloadClinic() }
  async function toggle(s) {
    try { await q(supabase.from('staff').update({ active: !s.active }).eq('id', s.id)); after() } catch (e) { fail(e) }
  }
  async function verify(s) {
    try { await q(supabase.from('staff').update({ license_verified: !s.license_verified }).eq('id', s.id)); after() } catch (e) { fail(e) }
  }
  return (
    <div className="card">
      <div className="card-head"><h3>{t('Team')}</h3><button className="btn small" onClick={() => setEdit({ role: 'doctor', can_prescribe: true, active: true })}>{t('Add staff member')}</button></div>
      {!rows ? <Spinner /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{t('Name')}</th><th>{t('Role')}</th><th>{t('Email')}</th><th>{t('Phone')}</th><th>{t('Licence')}</th><th>{t('Login')}</th><th></th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'dim'}>
              <td><b>{name(s, 'full_name')}</b>{!s.active && <span className="chip grey">{t('Inactive')}</span>}</td>
              <td>{t(roleLabel(s.role))}{s.can_prescribe && <div className="muted small">{t('Can prescribe')}</div>}</td>
              <td>{s.email}</td>
              <td className="num">{s.phone}</td>
              <td>{s.license_no || '—'}{s.license_no && <div className="small">{s.license_verified ? <span className="ok">{t('Verified')}</span> : <span className="muted">{t('Not verified')}</span>}</div>}</td>
              <td>{s.user_id ? <span className="ok">✓</span> : <button className="btn small" onClick={() => setLogin(s)}>{t('Create login')}</button>}</td>
              <td className="row-actions">
                <button className="btn small ghost" onClick={() => setEdit(s)}>{t('Edit')}</button>
                <button className="btn small ghost" onClick={() => toggle(s)}>{s.active ? t('Deactivate') : t('Activate')}</button>
                {admin && s.license_no && <button className="btn small ghost" onClick={() => verify(s)}>{s.license_verified ? t('Unverify') : t('Verify licence')}</button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <StaffModal staff={edit} clinicId={clinicId} admin={admin} onClose={() => setEdit(null)} onSaved={after} />}
      {login && <LoginModal staff={login} clinicId={clinicId} onClose={() => setLogin(null)} onSaved={after} />}
    </div>
  )
}

function StaffModal({ staff, clinicId, admin, onClose, onSaved }) {
  const { t, fail } = useApp()
  const [v, setV] = useState(staff)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      const fields = ['full_name', 'full_name_ar', 'role', 'email', 'phone', 'license_no', 'can_prescribe']
      const row = Object.fromEntries(fields.map((f) => [f, v[f] === '' ? null : v[f]]))
      if (row.role === 'reception') row.can_prescribe = false
      if (v.id) await q(supabase.from('staff').update(row).eq('id', v.id))
      else await q(supabase.from('staff').insert({ ...row, clinic_id: clinicId }))
      onSaved()
    } catch (err) { fail(err) }
    setBusy(false)
  }
  const roles = admin ? ['owner', 'doctor', 'reception'] : ['doctor', 'reception']
  return (
    <Modal title={v.id ? t('Edit staff member') : t('Add staff member')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Full name')}><input value={v.full_name || ''} onChange={set('full_name')} required autoFocus /></Field>
        <Field label={t('Name in Arabic')}><input value={v.full_name_ar || ''} onChange={set('full_name_ar')} dir="rtl" /></Field>
        <Field label={t('Role')}>
          <select value={v.role} onChange={set('role')} disabled={v.role === 'owner' && !admin}>
            {(v.role === 'owner' && !admin ? ['owner'] : roles).map((r) => <option key={r} value={r}>{t(roleLabel(r))}</option>)}
          </select>
        </Field>
        <Field label={t('Email')}><input type="email" value={v.email || ''} onChange={set('email')} /></Field>
        <Field label={t('Phone')}><input value={v.phone || ''} onChange={set('phone')} /></Field>
        {v.role !== 'reception' && <Field label={t('Medical licence number')}><input value={v.license_no || ''} onChange={set('license_no')} /></Field>}
        {v.role !== 'reception' && <label className="check"><input type="checkbox" checked={!!v.can_prescribe} onChange={set('can_prescribe')} /> {t('Can write prescriptions')}</label>}
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><Busy busy={busy} className="btn primary">{t('Save')}</Busy></div>
      </form>
    </Modal>
  )
}

export function LoginModal({ staff, clinicId, onClose, onSaved }) {
  const { t, fail, notify } = useApp()
  const [email, setEmail] = useState(staff.email || '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      const uid = await createLogin(email.trim(), password, clinicId)
      await q(supabase.from('staff').update({ user_id: uid, email: email.trim() }).eq('id', staff.id))
      notify(t('Login ready. Share the email and password with them privately.'))
      onSaved()
    } catch (err) { fail(err) }
    setBusy(false)
  }
  return (
    <Modal title={t('Create login for') + ' ' + staff.full_name} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Email')} wide><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></Field>
        <Field label={t('Temporary password')} wide hint={t('At least 8 characters. If this email already has an ArkClinic login, it is linked and its password stays the same.')}>
          <input type="text" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
        </Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><Busy busy={busy} className="btn primary">{t('Create login')}</Busy></div>
      </form>
    </Modal>
  )
}

function ServicesTab() {
  const { t, lang, clinicId, name, fail } = useApp()
  const [rows, reload] = useLoad(() => q(supabase.from('services').select('*').eq('clinic_id', clinicId).order('active', { ascending: false }).order('name')), [clinicId])
  const [edit, setEdit] = useState(null)
  async function save(e) {
    e.preventDefault()
    try {
      const row = { name: edit.name, name_ar: edit.name_ar || null, description: edit.description || null, price_piasters: toPiasters(edit.price), duration_min: Number(edit.duration_min) }
      if (edit.id) await q(supabase.from('services').update(row).eq('id', edit.id))
      else await q(supabase.from('services').insert({ ...row, clinic_id: clinicId }))
      setEdit(null); reload()
    } catch (err) { fail(err) }
  }
  async function toggle(s) { try { await q(supabase.from('services').update({ active: !s.active }).eq('id', s.id)); reload() } catch (e) { fail(e) } }
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value })
  return (
    <div className="card">
      <div className="card-head"><h3>{t('Services and prices')}</h3><button className="btn small" onClick={() => setEdit({ duration_min: 30, price: '' })}>{t('Add service')}</button></div>
      <p className="muted small">{t('Changing a price does not change past charges.')}</p>
      {!rows ? <Spinner /> : (
        <table className="table">
          <thead><tr><th>{t('Service')}</th><th>{t('Duration')}</th><th className="end">{t('Price')}</th><th></th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'dim'}>
              <td><b>{name(s)}</b><div className="muted small">{s.description}</div></td>
              <td>{s.duration_min} {t('min')}</td>
              <td className="num end">{egp(s.price_piasters, lang)}</td>
              <td className="row-actions">
                <button className="btn small ghost" onClick={() => setEdit({ ...s, price: s.price_piasters / 100 })}>{t('Edit')}</button>
                <button className="btn small ghost" onClick={() => toggle(s)}>{s.active ? t('Deactivate') : t('Activate')}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {edit && (
        <Modal title={edit.id ? t('Edit service') : t('Add service')} onClose={() => setEdit(null)}>
          <form onSubmit={save} className="grid2">
            <Field label={t('Name (English)')}><input value={edit.name || ''} onChange={set('name')} required autoFocus /></Field>
            <Field label={t('Name (Arabic)')}><input value={edit.name_ar || ''} onChange={set('name_ar')} dir="rtl" /></Field>
            <Field label={t('Description')} wide><input value={edit.description || ''} onChange={set('description')} /></Field>
            <Field label={t('Price (EGP)')}><input type="number" min="0" step="0.01" value={edit.price} onChange={set('price')} required /></Field>
            <Field label={t('Duration (minutes)')}><input type="number" min="5" step="5" value={edit.duration_min} onChange={set('duration_min')} required /></Field>
            <div className="actions wide"><button type="button" className="btn ghost" onClick={() => setEdit(null)}>{t('Cancel')}</button><button className="btn primary">{t('Save')}</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}

function HoursTab() {
  const { t, lang, clinicId, doctors, name, fail, notify } = useApp()
  const [doctorId, setDoctorId] = useState(doctors[0]?.id || '')
  const [rows, reload] = useLoad(async () => doctorId ? q(supabase.from('doctor_schedules').select('*').eq('doctor_id', doctorId).order('weekday').order('starts_at')) : [], [doctorId])
  const [off, reloadOff] = useLoad(() => q(supabase.from('time_off').select('*').eq('clinic_id', clinicId).gte('ends_at', new Date().toISOString()).order('starts_at')), [clinicId])
  const [newOff, setNewOff] = useState({ from: '', to: '', reason: '', doctor_id: '' })

  async function addSlot(weekday) {
    try { await q(supabase.from('doctor_schedules').insert({ clinic_id: clinicId, doctor_id: doctorId, weekday, starts_at: '12:00', ends_at: '20:00' })); reload() } catch (e) { fail(e) }
  }
  async function updSlot(s, k, v) { try { await q(supabase.from('doctor_schedules').update({ [k]: v }).eq('id', s.id)); reload() } catch (e) { fail(e) } }
  async function delSlot(s) { try { await q(supabase.from('doctor_schedules').delete().eq('id', s.id)); reload() } catch (e) { fail(e) } }
  async function addOff(e) {
    e.preventDefault()
    try {
      await q(supabase.from('time_off').insert({
        clinic_id: clinicId, doctor_id: newOff.doctor_id || null, reason: newOff.reason || null,
        starts_at: cairoToISO(newOff.from, '00:00'), ends_at: cairoToISO(newOff.to || newOff.from, '23:59'),
      }))
      setNewOff({ from: '', to: '', reason: '', doctor_id: '' }); reloadOff(); notify(t('Saved.'))
    } catch (err) { fail(err) }
  }
  async function delOff(o) { try { await q(supabase.from('time_off').delete().eq('id', o.id)); reloadOff() } catch (e) { fail(e) } }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>{t('Weekly hours')}</h3>
          <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>{doctors.map((d) => <option key={d.id} value={d.id}>{name(d, 'full_name')}</option>)}</select>
        </div>
        {!rows ? <Spinner /> : (
          <div className="hours">
            {DAYS.map(([d, wd, label]) => {
              const slots = rows.filter((r) => r.weekday === wd)
              return (
                <div key={d} className="hours-row">
                  <b className="day">{t(label)}</b>
                  {slots.length === 0 && <span className="muted">{t('Off')}</span>}
                  {slots.map((s) => (
                    <span key={s.id} className="slot-edit">
                      <input type="time" defaultValue={s.starts_at.slice(0, 5)} onBlur={(e) => updSlot(s, 'starts_at', e.target.value)} />–
                      <input type="time" defaultValue={s.ends_at.slice(0, 5)} onBlur={(e) => updSlot(s, 'ends_at', e.target.value)} />
                      <button className="icon-btn" onClick={() => delSlot(s)}>×</button>
                    </span>
                  ))}
                  <button className="link" onClick={() => addSlot(wd)}>+ {t('Add hours')}</button>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <div className="card">
        <h3>{t('Holidays and days off')}</h3>
        <form className="row wrap" onSubmit={addOff}>
          <select value={newOff.doctor_id} onChange={(e) => setNewOff({ ...newOff, doctor_id: e.target.value })}>
            <option value="">{t('Whole clinic')}</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{name(d, 'full_name')}</option>)}
          </select>
          <input type="date" value={newOff.from} onChange={(e) => setNewOff({ ...newOff, from: e.target.value })} required />
          <input type="date" value={newOff.to} onChange={(e) => setNewOff({ ...newOff, to: e.target.value })} />
          <input placeholder={t('Reason')} value={newOff.reason} onChange={(e) => setNewOff({ ...newOff, reason: e.target.value })} />
          <button className="btn small">{t('Add')}</button>
        </form>
        {!off ? <Spinner /> : off.length === 0 ? <p className="muted">{t('No upcoming days off.')}</p> : (
          <table className="table"><tbody>{off.map((o) => (
            <tr key={o.id}><td>{o.doctor_id ? name(doctors.find((d) => d.id === o.doctor_id), 'full_name') : t('Whole clinic')}</td><td className="num">{fmtDateTime(o.starts_at, lang)} → {fmtDateTime(o.ends_at, lang)}</td><td>{o.reason}</td><td><button className="icon-btn" onClick={() => delOff(o)}>×</button></td></tr>
          ))}</tbody></table>
        )}
      </div>
    </>
  )
}

function CategoriesTab() {
  const { t, clinicId, fail } = useApp()
  const [rows, reload] = useLoad(() => q(supabase.from('expense_categories').select('*').eq('clinic_id', clinicId).order('name')), [clinicId])
  const [nm, setNm] = useState('')
  async function add(e) { e.preventDefault(); try { await q(supabase.from('expense_categories').insert({ clinic_id: clinicId, name: nm })); setNm(''); reload() } catch (err) { fail(err) } }
  async function del(c) { try { await q(supabase.from('expense_categories').delete().eq('id', c.id)); reload() } catch (e) { fail(e) } }
  return (
    <div className="card">
      <h3>{t('Expense categories')}</h3>
      <form className="row" onSubmit={add}><input value={nm} onChange={(e) => setNm(e.target.value)} placeholder={t('New category')} required /><button className="btn small">{t('Add')}</button></form>
      <div className="chips">{(rows || []).map((c) => <span key={c.id} className="chip blue">{t(c.name)} <button className="x" onClick={() => del(c)}>×</button></span>)}</div>
    </div>
  )
}

function TemplatesTab() {
  const { t, clinicId, fail, notify } = useApp()
  const [rows, reload] = useLoad(() => q(supabase.from('message_templates').select('*').order('kind')), [clinicId])
  const [drafts, setDrafts] = useState({})
  if (!rows) return <Spinner />
  const get = (kind, lang) => rows.find((r) => r.kind === kind && r.lang === lang && r.clinic_id === clinicId) || rows.find((r) => r.kind === kind && r.lang === lang && !r.clinic_id)
  async function save(kind, lang) {
    const body = drafts[kind + lang]
    if (body == null) return
    try {
      const own = rows.find((r) => r.kind === kind && r.lang === lang && r.clinic_id === clinicId)
      if (own) await q(supabase.from('message_templates').update({ body }).eq('id', own.id))
      else await q(supabase.from('message_templates').insert({ clinic_id: clinicId, kind, lang, body }))
      notify(t('Saved.')); reload()
    } catch (e) { fail(e) }
  }
  return (
    <div className="card">
      <h3>{t('WhatsApp texts')}</h3>
      <p className="muted small">{t('Use {patient}, {clinic}, {doctor}, {date} and {time}. No medical details in messages.')}</p>
      {KINDS.map(([kind, label]) => (
        <div key={kind} className="tpl">
          <b>{t(label)}</b>
          <div className="grid2">
            {['en', 'ar'].map((lang) => (
              <textarea key={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} rows={3} defaultValue={get(kind, lang)?.body}
                onChange={(e) => setDrafts({ ...drafts, [kind + lang]: e.target.value })} onBlur={() => save(kind, lang)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const EXPORT_TABLES = ['clinics', 'staff', 'services', 'doctor_schedules', 'time_off', 'patients', 'medical_alerts', 'packages', 'appointments',
  'consultations', 'consultation_corrections', 'prescriptions', 'attachments', 'invoices', 'payments', 'expenses', 'expense_categories', 'messages', 'message_templates']

function DataTab() {
  const { t, lang, clinicId, clinic, staffList, name, fail } = useApp()
  const [busy, setBusy] = useState(false)
  const [log] = useLoad(() => q(supabase.from('audit_log').select('*').eq('clinic_id', clinicId).order('at', { ascending: false }).limit(100)), [clinicId])
  async function exportAll() {
    setBusy(true)
    try {
      const out = { exported_at: new Date().toISOString(), clinic_id: clinicId }
      for (const tb of EXPORT_TABLES) {
        let all = [], from = 0
        while (true) {
          const qy = tb === 'clinics' ? supabase.from(tb).select('*').eq('id', clinicId) : supabase.from(tb).select('*').eq('clinic_id', clinicId)
          const part = await q(qy.range(from, from + 999))
          all = all.concat(part); if (part.length < 1000) break; from += 1000
        }
        out[tb] = all
      }
      await supabase.rpc('log_access', { c: clinicId, p_entity: 'clinics', p_entity_id: clinicId, p_detail: 'exported all clinic data' })
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = `arkclinic-export-${(clinic?.name || 'clinic').replace(/\W+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
    } catch (e) { fail(e) }
    setBusy(false)
  }
  return (
    <>
      <div className="card">
        <h3>{t('Export clinic data')}</h3>
        <p className="muted">{t('Download every record of this clinic as one file, for handover or your own backup. Uploaded files stay in storage.')}</p>
        <Busy busy={busy} className="btn" onClick={exportAll}>{t('Download export')}</Busy>
      </div>
      <div className="card">
        <h3>{t('Access history')}</h3>
        <p className="muted small">{t('Who opened or changed records. This history cannot be edited.')}</p>
        {!log ? <Spinner /> : log.length === 0 ? <Empty>{t('Nothing yet.')}</Empty> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('When')}</th><th>{t('Who')}</th><th>{t('Action')}</th><th>{t('Record')}</th></tr></thead>
            <tbody>{log.map((l) => (
              <tr key={l.id}>
                <td className="num">{fmtDateTime(l.at, lang)}</td>
                <td>{l.staff_id ? name(staffList.find((s) => s.id === l.staff_id), 'full_name') : <span className="muted">{t('System')}</span>}</td>
                <td>{t({ view: 'Viewed', insert: 'Created', update: 'Changed', delete: 'Deleted' }[l.action] || l.action)}</td>
                <td className="muted">{l.entity}{l.detail?.note ? ` · ${l.detail.note}` : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  )
}
