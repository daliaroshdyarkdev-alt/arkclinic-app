import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { age, egp, fmtDate, fmtDateTime, toPiasters } from '../lib/format.js'
import { Busy, Empty, Field, Modal, Spinner, Status, Tabs } from '../components/ui.jsx'
import { BookingModal } from '../components/Booking.jsx'
import { NewInvoiceModal, PaymentModal, ReceiptModal } from '../components/Money.jsx'
import { WhatsAppMenu, KINDS } from '../components/WhatsApp.jsx'
import { PatientForm } from './Patients.jsx'

export default function PatientFile() {
  const { id } = useParams()
  const { t, lang, clinicId, isDoctor, isOwner, canMoney, fail, notify, name, staffList, me } = useApp()
  const nav = useNavigate()
  const [tab, setTab] = useState('bookings')
  const [modal, setModal] = useState(null)
  const [p, reloadP] = useLoad(() => q(supabase.from('patients').select('*').eq('id', id).single()), [id])
  const [alerts, reloadAlerts] = useLoad(async () => isDoctor ? q(supabase.from('medical_alerts').select('*').eq('patient_id', id).order('level')) : [], [id, isDoctor])
  const [balance, reloadBalance] = useLoad(() => q(supabase.from('patient_balances').select('*').eq('patient_id', id).maybeSingle()), [id])

  // Medical reads are recorded
  useEffect(() => { if (isDoctor) supabase.rpc('log_access', { c: clinicId, p_entity: 'patients', p_entity_id: id, p_detail: 'opened patient file' }) }, [id])

  if (!p) return <div className="page"><Spinner /></div>
  const docName = (sid) => name(staffList.find((x) => x.id === sid), 'full_name')

  async function archive() {
    const on = !p.archived_at
    if (!confirm(on ? t('Archive this patient? The record is kept and can be restored.') : t('Restore this patient?'))) return
    try { await q(supabase.from('patients').update({ archived_at: on ? new Date().toISOString() : null }).eq('id', id)); reloadP() } catch (e) { fail(e) }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="muted small"><Link to="/patients">{t('Patients')}</Link> / #{p.file_no}</div>
          <h1>{p.full_name} {p.archived_at && <span className="chip grey">{t('Archived')}</span>}</h1>
          <p className="muted">
            {[p.gender && t(p.gender === 'female' ? 'Female' : 'Male'), p.birth_date && `${age(p.birth_date)} ${t('years')}`, p.phone, p.phone2].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => setModal({ type: 'book' })}>{t('New booking')}</button>
          {isDoctor && <button className="btn" onClick={() => newConsultation()}>{t('New consultation')}</button>}
          {canMoney && <button className="btn ghost" onClick={() => setModal({ type: 'charge' })}>{t('New charge')}</button>}
          <WhatsAppMenu patient={p} />
          <button className="btn ghost" onClick={() => setModal({ type: 'edit' })}>{t('Edit')}</button>
          <button className="btn ghost" onClick={archive}>{p.archived_at ? t('Restore') : t('Archive')}</button>
        </div>
      </div>

      <div className="strip">
        <div className="strip-item"><span>{t('Balance due')}</span><b className={balance?.due_piasters > 0 ? 'due' : ''}>{egp(balance?.due_piasters || 0, lang)}</b></div>
        <div className="strip-item"><span>WhatsApp</span><b>{p.whatsapp_consent ? t('Agreed') + (p.consent_at ? ' · ' + fmtDate(p.consent_at, lang) : '') : t('No consent')}</b></div>
        <div className="strip-item"><span>{t('Message language')}</span><b>{p.preferred_lang === 'ar' ? 'العربية' : 'English'}</b></div>
        {isDoctor && (
          <div className="strip-item grow">
            <span>{t('Alerts')}</span>
            <div className="alerts">
              {(alerts || []).map((a) => (
                <span key={a.id} className={'alert ' + a.level}>{a.label}
                  <button className="x" title={t('Remove')} onClick={async () => { if (confirm(t('Remove this alert?'))) { await supabase.from('medical_alerts').delete().eq('id', a.id); reloadAlerts() } }}>×</button>
                </span>
              ))}
              <button className="link" onClick={() => setModal({ type: 'alert' })}>+ {t('Add alert')}</button>
            </div>
          </div>
        )}
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        ['bookings', t('Bookings')], ['packages', t('Packages')], canMoney || isDoctor ? ['billing', t('Billing')] : null,
        isDoctor && ['visits', t('Visits')], isDoctor && ['rx', t('Prescriptions')], isDoctor && ['files', t('Files')], ['messages', 'WhatsApp'],
      ]} />

      {tab === 'bookings' && <BookingsTab patient={p} />}
      {tab === 'packages' && <PackagesTab patient={p} onCharge={(pkg) => setModal({ type: 'charge', pkg })} />}
      {tab === 'billing' && <BillingTab patient={p} onChange={reloadBalance} />}
      {tab === 'visits' && <VisitsTab patient={p} />}
      {tab === 'rx' && <RxTab patient={p} />}
      {tab === 'files' && <FilesTab patient={p} />}
      {tab === 'messages' && <MessagesTab patient={p} />}

      {modal?.type === 'book' && <BookingModal patient={p} onClose={() => setModal(null)} onSaved={() => { setModal(null); setTab('bookings') }} />}
      {modal?.type === 'charge' && <NewInvoiceModal patient={p} pkg={modal.pkg} onClose={() => setModal(null)} onSaved={() => { setModal(null); reloadBalance(); setTab('billing') }} />}
      {modal?.type === 'edit' && <EditPatient patient={p} onClose={() => setModal(null)} onSaved={() => { setModal(null); reloadP() }} />}
      {modal?.type === 'alert' && <AlertModal patient={p} onClose={() => setModal(null)} onSaved={() => { setModal(null); reloadAlerts() }} />}
    </div>
  )

  async function newConsultation() {
    try {
      const row = await q(supabase.from('consultations').insert({ clinic_id: clinicId, patient_id: id, doctor_id: me.id }).select('id').single())
      nav(`/consult/${row.id}`)
    } catch (e) { fail(e) }
  }
}

function EditPatient({ patient, onClose, onSaved }) {
  const { t, fail } = useApp()
  const [v, setV] = useState(patient)
  const bind = (k, type) => ({
    value: type === 'checkbox' ? undefined : v[k] ?? '',
    checked: type === 'checkbox' ? !!v[k] : undefined,
    onChange: (e) => setV((o) => ({ ...o, [k]: type === 'checkbox' ? e.target.checked : e.target.value })),
  })
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      const fields = ['full_name', 'phone', 'phone2', 'gender', 'birth_date', 'address', 'preferred_lang', 'whatsapp_consent']
      const upd = Object.fromEntries(fields.map((f) => [f, v[f] === '' ? null : v[f]]))
      if (v.whatsapp_consent && !patient.whatsapp_consent) upd.consent_at = new Date().toISOString()
      if (!v.whatsapp_consent) upd.consent_at = null
      await q(supabase.from('patients').update(upd).eq('id', patient.id))
      onSaved()
    } catch (err) { fail(err) }
    setBusy(false)
  }
  return (
    <Modal title={t('Edit patient')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <PatientForm v={v} bind={bind} />
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><Busy busy={busy} className="btn primary">{t('Save')}</Busy></div>
      </form>
    </Modal>
  )
}

function AlertModal({ patient, onClose, onSaved }) {
  const { t, clinicId, fail } = useApp()
  const [label, setLabel] = useState('')
  const [level, setLevel] = useState('high')
  async function save(e) {
    e.preventDefault()
    try { await q(supabase.from('medical_alerts').insert({ clinic_id: clinicId, patient_id: patient.id, label, level })); onSaved() } catch (err) { fail(err) }
  }
  return (
    <Modal title={t('Add alert')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Allergy or condition')} wide><input value={label} onChange={(e) => setLabel(e.target.value)} required autoFocus /></Field>
        <Field label={t('Importance')}>
          <select value={level} onChange={(e) => setLevel(e.target.value)}><option value="high">{t('High')}</option><option value="medium">{t('Medium')}</option><option value="info">{t('Info')}</option></select>
        </Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn primary">{t('Save')}</button></div>
      </form>
    </Modal>
  )
}

function BookingsTab({ patient }) {
  const { t, lang, name, staffList } = useApp()
  const [rows, reload] = useLoad(() => q(supabase.from('appointments').select('*, service:services(name, name_ar)').eq('patient_id', patient.id).order('starts_at', { ascending: false }).limit(100)), [patient.id])
  const [res, setRes] = useState(null)
  if (!rows) return <Spinner />
  if (!rows.length) return <Empty>{t('No bookings yet.')}</Empty>
  return (
    <div className="card">
      <table className="table">
        <thead><tr><th>{t('Date')}</th><th>{t('Doctor')}</th><th>{t('Service')}</th><th>{t('Status')}</th><th></th></tr></thead>
        <tbody>{rows.map((a) => (
          <tr key={a.id}>
            <td className="num">{a.is_walk_in ? fmtDate(a.starts_at, lang) + ' · ' + t('Walk-in') : fmtDateTime(a.starts_at, lang)}</td>
            <td>{name(staffList.find((s) => s.id === a.doctor_id), 'full_name')}</td>
            <td>{name(a.service)}</td>
            <td><Status value={a.status} /></td>
            <td className="row-actions">{a.status === 'reserved' && <button className="btn small ghost" onClick={() => setRes(a)}>{t('Move')}</button>}</td>
          </tr>
        ))}</tbody>
      </table>
      {res && <BookingModal mode="reschedule" appointment={{ ...res, patient }} onClose={() => setRes(null)} onSaved={() => { setRes(null); reload() }} />}
    </div>
  )
}

function PackagesTab({ patient, onCharge }) {
  const { t, lang, clinicId, doctors, name, fail, canMoney, isDoctor } = useApp()
  const [rows, reload] = useLoad(() => q(supabase.from('packages').select('*').eq('patient_id', patient.id).order('created_at', { ascending: false })), [patient.id])
  const [bal] = useLoad(() => q(supabase.from('invoice_balances').select('*').eq('patient_id', patient.id)), [patient.id, rows])
  const [adding, setAdding] = useState(false)
  async function stop(pk) {
    if (!confirm(t('Stop this package? Remaining sessions will not be booked.'))) return
    try { await q(supabase.from('packages').update({ status: 'stopped' }).eq('id', pk.id)); reload() } catch (e) { fail(e) }
  }
  return (
    <div className="card">
      <div className="card-head"><h3>{t('Session packages')}</h3><button className="btn small" onClick={() => setAdding(true)}>{t('New package')}</button></div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="muted">{t('No packages yet.')}</p> : rows.map((pk) => {
        const inv = (bal || []).filter((b) => b.invoice_id && b.total_piasters > 0 && rowsInv(b, pk))
        const billed = inv.reduce((a, b) => a + b.total_piasters, 0), due = inv.reduce((a, b) => a + b.due_piasters, 0)
        return (
          <div key={pk.id} className="pkg">
            <div className="grow">
              <b>{pk.name}</b> <Status value={pk.status} />
              <div className="muted small">{name(doctors.find((d) => d.id === pk.doctor_id), 'full_name')} · {t('started')} {fmtDate(pk.started_on, lang)} · {egp(pk.price_piasters, lang)}</div>
              <div className="progress"><span style={{ width: `${Math.min(100, (pk.sessions_used / pk.sessions_total) * 100)}%` }} /></div>
              <div className="small">{pk.sessions_used} {t('of')} {pk.sessions_total} {t('sessions done')} · {pk.sessions_total - pk.sessions_used} {t('left')}
                {' · '}{billed === 0 ? <span className="due">{t('Not charged yet')}</span> : due > 0 ? <span className="due">{t('Due')} {egp(due, lang)}</span> : <span className="ok">{t('Paid')}</span>}
              </div>
            </div>
            <div className="row">
              {canMoney && billed === 0 && <button className="btn small" onClick={() => onCharge(pk)}>{t('Charge')}</button>}
              {pk.status === 'active' && <button className="btn small ghost" onClick={() => stop(pk)}>{t('Stop')}</button>}
            </div>
          </div>
        )
      })}
      {adding && <PackageModal patient={patient} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload() }} />}
    </div>
  )
  function rowsInv(b, pk) { return b.description === pk.name || b.package_id === pk.id }
}

function PackageModal({ patient, onClose, onSaved }) {
  const { t, clinicId, doctors, name, fail, me, isDoctor } = useApp()
  const [services] = useLoad(() => q(supabase.from('services').select('*').eq('clinic_id', clinicId).eq('active', true)), [clinicId])
  const [v, setV] = useState({ name: '', sessions_total: 10, price: '', doctor_id: isDoctor && me ? me.id : doctors[0]?.id, service_id: '' })
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  useEffect(() => {
    const s = services?.find((x) => x.id === v.service_id) || services?.[0]
    if (s && !v.service_id) setV((o) => ({ ...o, service_id: s.id, price: String((s.price_piasters * o.sessions_total) / 100) }))
  }, [services])
  async function save(e) {
    e.preventDefault()
    try {
      await q(supabase.from('packages').insert({
        clinic_id: clinicId, patient_id: patient.id, doctor_id: v.doctor_id || null, service_id: v.service_id || null,
        name: v.name, sessions_total: Number(v.sessions_total), price_piasters: toPiasters(v.price),
      }))
      onSaved()
    } catch (err) { fail(err) }
  }
  return (
    <Modal title={t('New package')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Package name')} wide><input value={v.name} onChange={set('name')} placeholder={t('e.g. Frozen shoulder — 10 sessions')} required autoFocus /></Field>
        <Field label={t('Doctor')}><select value={v.doctor_id} onChange={set('doctor_id')}>{doctors.map((d) => <option key={d.id} value={d.id}>{name(d, 'full_name')}</option>)}</select></Field>
        <Field label={t('Session service')}><select value={v.service_id} onChange={set('service_id')}>{(services || []).map((s) => <option key={s.id} value={s.id}>{name(s)}</option>)}</select></Field>
        <Field label={t('Number of sessions')}><input type="number" min="1" value={v.sessions_total} onChange={set('sessions_total')} required /></Field>
        <Field label={t('Package price (EGP)')}><input type="number" min="0" step="0.01" value={v.price} onChange={set('price')} required /></Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn primary">{t('Save package')}</button></div>
      </form>
    </Modal>
  )
}

function BillingTab({ patient, onChange }) {
  const { t, lang, canMoney, isOwner, fail } = useApp()
  const [rows, reload] = useLoad(async () => {
    const inv = await q(supabase.from('invoice_balances').select('*').eq('patient_id', patient.id).order('created_at', { ascending: false }))
    return inv
  }, [patient.id])
  const [modal, setModal] = useState(null)
  const done = () => { setModal(null); reload(); onChange?.() }
  async function voidInv(i) {
    const reason = prompt(t('Why are you voiding this charge?'))
    if (!reason) return
    try { await q(supabase.from('invoices').update({ voided_at: new Date().toISOString(), void_reason: reason }).eq('id', i.invoice_id)); done() } catch (e) { fail(e) }
  }
  if (!rows) return <Spinner />
  return (
    <div className="card">
      {rows.length === 0 ? <p className="muted">{t('No charges yet.')}</p> : (
        <table className="table">
          <thead><tr><th>#</th><th>{t('Date')}</th><th>{t('Description')}</th><th className="end">{t('Total')}</th><th className="end">{t('Paid')}</th><th className="end">{t('Due')}</th><th></th></tr></thead>
          <tbody>{rows.map((i) => (
            <tr key={i.invoice_id} className={i.voided_at ? 'dim' : ''}>
              <td className="num">{i.invoice_no}</td>
              <td className="num">{fmtDate(i.created_at, lang)}</td>
              <td>{i.description} {i.voided_at && <span className="chip grey">{t('Void')}</span>}</td>
              <td className="num end">{egp(i.total_piasters, lang)}</td>
              <td className="num end">{egp(i.paid_piasters, lang)}</td>
              <td className={'num end ' + (i.due_piasters > 0 ? 'due' : '')}>{egp(i.due_piasters, lang)}</td>
              <td className="row-actions">
                {canMoney && !i.voided_at && i.due_piasters > 0 && <button className="btn small primary" onClick={() => setModal({ type: 'pay', i })}>{t('Pay')}</button>}
                <button className="btn small ghost" onClick={() => setModal({ type: 'receipt', i })}>{t('Receipt')}</button>
                {isOwner && !i.voided_at && i.paid_piasters > 0 && <button className="btn small ghost" onClick={() => setModal({ type: 'refund', i })}>{t('Refund')}</button>}
                {canMoney && !i.voided_at && i.paid_piasters === 0 && <button className="btn small ghost" onClick={() => voidInv(i)}>{t('Void')}</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {modal?.type === 'pay' && <PaymentModal invoice={modal.i} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'refund' && <PaymentModal invoice={modal.i} refund onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'receipt' && <ReceiptModal invoice={modal.i} patient={patient} onClose={() => setModal(null)} />}
    </div>
  )
}

function VisitsTab({ patient }) {
  const { t, lang, name, staffList } = useApp()
  const [rows] = useLoad(() => q(supabase.from('consultations').select('id, created_at, doctor_id, complaint, diagnosis, status, specialty_data').eq('patient_id', patient.id).order('created_at', { ascending: false })), [patient.id])
  if (!rows) return <Spinner />
  if (!rows.length) return <Empty>{t('No visits recorded yet.')}</Empty>
  return (
    <div className="card">
      <div className="timeline">
        {rows.map((c) => (
          <Link key={c.id} to={`/consult/${c.id}`} className="tl-item">
            <span className="tl-date">{fmtDate(c.created_at, lang)}</span>
            <div className="grow">
              <b>{c.diagnosis || c.complaint || t('Consultation')}</b>
              <div className="muted small">{name(staffList.find((s) => s.id === c.doctor_id), 'full_name')}
                {c.specialty_data?.pain != null && ` · ${t('Pain')} ${c.specialty_data.pain}/10`}
                {c.specialty_data?.outcome_score != null && ` · ${c.specialty_data.outcome_tool || t('Score')} ${c.specialty_data.outcome_score}`}
              </div>
            </div>
            <Status value={c.status} />
          </Link>
        ))}
      </div>
    </div>
  )
}

function RxTab({ patient }) {
  const { t, lang, name, staffList } = useApp()
  const [rows] = useLoad(() => q(supabase.from('prescriptions').select('*').eq('patient_id', patient.id).order('created_at', { ascending: false })), [patient.id])
  if (!rows) return <Spinner />
  if (!rows.length) return <Empty>{t('No prescriptions yet.')}</Empty>
  return (
    <div className="card">
      {rows.map((r) => (
        <div key={r.id} className="rx">
          <div className="muted small">{fmtDate(r.created_at, lang)} · {name(staffList.find((s) => s.id === r.doctor_id), 'full_name')}</div>
          <ol>{(r.items || []).map((it, i) => <li key={i}><b>{it.medicine}</b> {[it.dose, it.frequency, it.duration].filter(Boolean).join(' · ')} {it.instructions && <span className="muted">— {it.instructions}</span>}</li>)}</ol>
          {r.consultation_id && <Link className="link small" to={`/consult/${r.consultation_id}`}>{t('Open visit')}</Link>}
        </div>
      ))}
    </div>
  )
}

export function FilesTab({ patient, consultationId }) {
  const { t, lang, clinicId, me, fail, notify } = useApp()
  const [rows, reload] = useLoad(() => {
    let qy = supabase.from('attachments').select('*').eq('patient_id', patient.id).order('created_at', { ascending: false })
    if (consultationId) qy = qy.eq('consultation_id', consultationId)
    return q(qy)
  }, [patient.id, consultationId])
  const [busy, setBusy] = useState(false)
  async function upload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) return fail(new Error(t('Files must be under 10 MB.')))
    setBusy(true)
    try {
      const safe = file.name.replace(/[^\w.\-]+/g, '_')
      const path = `${clinicId}/patients/${patient.id}/${Date.now()}_${safe}`
      const { error } = await supabase.storage.from('clinic-files').upload(path, file, { contentType: file.type })
      if (error) throw error
      await q(supabase.from('attachments').insert({
        clinic_id: clinicId, patient_id: patient.id, consultation_id: consultationId || null, file_name: file.name,
        storage_path: path, mime_type: file.type, size_bytes: file.size, uploaded_by: me?.id,
      }))
      notify(t('File uploaded.'))
      reload()
    } catch (err) { fail(err) }
    setBusy(false)
    e.target.value = ''
  }
  async function open(a) {
    const { data, error } = await supabase.storage.from('clinic-files').createSignedUrl(a.storage_path, 120)
    if (error) return fail(error)
    supabase.rpc('log_access', { c: clinicId, p_entity: 'attachments', p_entity_id: a.id, p_detail: 'opened file' })
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  return (
    <div className="card">
      <div className="card-head">
        <h3>{t('Files')}</h3>
        <label className="btn small">{busy ? '…' : t('Upload file')}<input type="file" hidden onChange={upload} accept="image/*,application/pdf" /></label>
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="muted">{t('No files yet.')}</p> : (
        <ul className="files">
          {rows.map((a) => (
            <li key={a.id}><button className="link" onClick={() => open(a)}>{a.file_name}</button> <span className="muted small">{fmtDate(a.created_at, lang)} · {Math.round((a.size_bytes || 0) / 1024)} KB</span></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MessagesTab({ patient }) {
  const { t, lang } = useApp()
  const [rows] = useLoad(() => q(supabase.from('messages').select('*').eq('patient_id', patient.id).order('sent_at', { ascending: false })), [patient.id])
  if (!rows) return <Spinner />
  if (!rows.length) return <Empty>{t('No WhatsApp messages sent yet.')}</Empty>
  return (
    <div className="card">
      <table className="table"><tbody>{rows.map((m) => (
        <tr key={m.id}><td className="num">{fmtDateTime(m.sent_at, lang)}</td><td>{t((KINDS.find((k) => k[0] === m.kind) || [])[1] || m.kind)}</td><td>{m.lang === 'ar' ? 'العربية' : 'English'}</td><td><Status value={m.status} /></td></tr>
      ))}</tbody></table>
    </div>
  )
}
