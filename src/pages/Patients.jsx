import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { age, egp, normalizeAr } from '../lib/format.js'
import { Busy, Empty, Field, Modal, Spinner } from '../components/ui.jsx'

export default function Patients() {
  const { t, lang, clinicId } = useApp()
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [adding, setAdding] = useState(false)
  useEffect(() => { const id = setTimeout(() => setSearch(text), 250); return () => clearTimeout(id) }, [text])

  const [rows] = useLoad(async () => {
    let qy = supabase.from('patients').select('id, file_no, full_name, phone, gender, birth_date, whatsapp_consent, archived_at').eq('clinic_id', clinicId)
    qy = archived ? qy.not('archived_at', 'is', null) : qy.is('archived_at', null)
    if (search.trim()) qy = qy.ilike('search_text', `%${normalizeAr(search)}%`)
    const list = await q(qy.order('created_at', { ascending: false }).limit(100))
    const bal = list.length ? await q(supabase.from('patient_balances').select('patient_id, due_piasters').in('patient_id', list.map((p) => p.id))) : []
    return list.map((p) => ({ ...p, due: bal.find((b) => b.patient_id === p.id)?.due_piasters || 0 }))
  }, [clinicId, search, archived])

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Patients')}</h1><p className="muted">{t('Search by name, phone or file number.')}</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}>{t('New patient')}</button>
      </div>
      <div className="toolbar">
        <input className="search" autoFocus placeholder={t('Search name, phone or file number')} value={text} onChange={(e) => setText(e.target.value)} />
        <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> {t('Archived')}</label>
      </div>
      <div className="card">
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{t('No patients found.')}</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t('File')}</th><th>{t('Name')}</th><th>{t('Phone')}</th><th>{t('Age')}</th><th>{t('Balance')}</th><th>WhatsApp</th></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => nav(`/patients/${p.id}`)}>
                    <td className="num">#{p.file_no}</td>
                    <td><Link to={`/patients/${p.id}`}>{p.full_name}</Link></td>
                    <td className="num">{p.phone}</td>
                    <td>{age(p.birth_date)}</td>
                    <td className={p.due > 0 ? 'due num' : 'num muted'}>{p.due > 0 ? egp(p.due, lang) : '—'}</td>
                    <td>{p.whatsapp_consent ? '✓' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <NewPatientModal onClose={() => setAdding(false)} onSaved={(p) => nav(`/patients/${p.id}`)} />}
    </div>
  )
}

export function PatientForm({ v, bind }) {
  const { t } = useApp()
  return (
    <>
      <Field label={t('Full name')} wide><input {...bind('full_name')} required autoFocus /></Field>
      <Field label={t('Mobile')}><input {...bind('phone')} inputMode="tel" placeholder="01xxxxxxxxx" /></Field>
      <Field label={t('Second phone')}><input {...bind('phone2')} inputMode="tel" /></Field>
      <Field label={t('Gender')}>
        <select {...bind('gender')}><option value="">—</option><option value="female">{t('Female')}</option><option value="male">{t('Male')}</option></select>
      </Field>
      <Field label={t('Date of birth')}><input type="date" {...bind('birth_date')} /></Field>
      <Field label={t('Address')} wide><input {...bind('address')} /></Field>
      <Field label={t('Message language')}>
        <select {...bind('preferred_lang')}><option value="ar">العربية</option><option value="en">English</option></select>
      </Field>
      <label className="check"><input type="checkbox" {...bind('whatsapp_consent', 'checkbox')} /> {t('Agrees to WhatsApp messages')}</label>
    </>
  )
}

export function NewPatientModal({ initialName = '', onClose, onSaved }) {
  const { t, clinicId, me, fail, notify } = useApp()
  const [v, setV] = useState({ full_name: /\d/.test(initialName) ? '' : initialName, phone: /\d/.test(initialName) ? initialName : '', preferred_lang: 'ar', whatsapp_consent: false })
  const bind = (k, type) => ({
    value: type === 'checkbox' ? undefined : v[k] ?? '',
    checked: type === 'checkbox' ? !!v[k] : undefined,
    onChange: (e) => setV((o) => ({ ...o, [k]: type === 'checkbox' ? e.target.checked : e.target.value })),
  })
  const [dupes, setDupes] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const id = setTimeout(async () => {
      const ors = []
      const ph = (v.phone || '').replace(/[^\d+]/g, '')
      if (ph.length >= 8) ors.push(`phone.eq.${ph}`, `phone2.eq.${ph}`)
      if (v.full_name?.trim().length >= 3) ors.push(`search_text.ilike."%${normalizeAr(v.full_name).replace(/["\\,()]/g, '')}%"`)
      if (!ors.length) return setDupes([])
      const { data } = await supabase.from('patients').select('id, full_name, phone, file_no, whatsapp_consent, preferred_lang').eq('clinic_id', clinicId).or(ors.join(',')).limit(5)
      setDupes(data || [])
    }, 400)
    return () => clearTimeout(id)
  }, [v.phone, v.full_name])

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const clean = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === '' ? null : x]))
      const row = await q(supabase.from('patients').insert({
        ...clean, clinic_id: clinicId, created_by: me?.id, consent_at: v.whatsapp_consent ? new Date().toISOString() : null,
      }).select('id, full_name, phone, file_no, whatsapp_consent, preferred_lang').single())
      notify(t('Patient saved. File number') + ' #' + row.file_no)
      onSaved?.(row)
    } catch (err) { fail(err) }
    setBusy(false)
  }

  return (
    <Modal title={t('New patient')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <PatientForm v={v} bind={bind} />
        {dupes.length > 0 && (
          <div className="warn wide">
            <b>{t('Possible duplicate')}</b>
            {dupes.map((d) => (
              <div key={d.id} className="row">
                <span>#{d.file_no} · {d.full_name} · {d.phone}</span>
                <button type="button" className="link" onClick={() => onSaved?.(d)}>{t('Use this patient')}</button>
              </div>
            ))}
            <div className="small">{t('Family members can share a phone number. Save anyway if this is a different person.')}</div>
          </div>
        )}
        <div className="actions wide">
          <button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button>
          <Busy busy={busy} className="btn primary" type="submit">{t('Save patient')}</Busy>
        </div>
      </form>
    </Modal>
  )
}
