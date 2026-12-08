import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { age, fmtDate, fmtDateTime } from '../lib/format.js'
import { Busy, Field, Spinner, Status } from '../components/ui.jsx'
import { FilesTab } from './PatientFile.jsx'

const EMPTY_RX = { medicine: '', dose: '', frequency: '', duration: '', instructions: '' }

export default function Consultation() {
  const { id } = useParams()
  const { t, lang, clinicId, me, name, staffList, fail, notify, clinic } = useApp()
  const nav = useNavigate()
  const [c, setC] = useState(null)
  const [patient, setPatient] = useState(null)
  const [alerts, setAlerts] = useState([])
  const [history, setHistory] = useState([])
  const [corrections, setCorrections] = useState([])
  const [rx, setRx] = useState([])
  const [newRx, setNewRx] = useState([{ ...EMPTY_RX }])
  const [busy, setBusy] = useState(false)
  const [correction, setCorrection] = useState('')

  async function load() {
    try {
      const row = await q(supabase.from('consultations').select('*').eq('id', id).single())
      const [p, al, hist, cor, pr] = await Promise.all([
        q(supabase.from('patients').select('*').eq('id', row.patient_id).single()),
        q(supabase.from('medical_alerts').select('*').eq('patient_id', row.patient_id)),
        q(supabase.from('consultations').select('id, created_at, diagnosis, specialty_data, doctor_id').eq('patient_id', row.patient_id).eq('status', 'locked').neq('id', id).order('created_at', { ascending: false }).limit(6)),
        q(supabase.from('consultation_corrections').select('*').eq('consultation_id', id).order('created_at')),
        q(supabase.from('prescriptions').select('*').eq('consultation_id', id).order('created_at')),
      ])
      setC({ ...row, specialty_data: { rom: [], exercises: [], ...row.specialty_data } })
      setPatient(p); setAlerts(al); setHistory(hist); setCorrections(cor); setRx(pr)
      supabase.rpc('log_access', { c: row.clinic_id, p_entity: 'consultations', p_entity_id: id, p_detail: 'opened consultation' })
    } catch (e) { fail(e) }
  }
  useEffect(() => { load() }, [id])

  if (!c || !patient) return <div className="page"><Spinner /></div>
  const locked = c.status === 'locked'
  const mine = c.doctor_id === me?.id
  const editable = !locked && mine
  const sd = c.specialty_data
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value })
  const setSd = (k, v) => setC({ ...c, specialty_data: { ...sd, [k]: v } })
  const setVital = (k) => (e) => setC({ ...c, vitals: { ...c.vitals, [k]: e.target.value } })
  const isPhysio = (clinic?.specialty || 'physiotherapy').toLowerCase().includes('physio')

  async function save(lock) {
    if (lock && !confirm(t('Complete and lock this consultation? It cannot be edited afterwards; corrections are added as notes.'))) return
    setBusy(true)
    try {
      const fields = ['complaint', 'history', 'examination', 'diagnosis', 'treatment', 'vitals', 'specialty_data', 'follow_up_on']
      const upd = Object.fromEntries(fields.map((f) => [f, c[f] === '' ? null : c[f]]))
      await q(supabase.from('consultations').update(upd).eq('id', id))
      const items = newRx.filter((r) => r.medicine.trim())
      if (items.length && me?.can_prescribe) {
        await q(supabase.from('prescriptions').insert({ clinic_id: c.clinic_id, consultation_id: id, patient_id: c.patient_id, doctor_id: me.id, items }))
        setNewRx([{ ...EMPTY_RX }])
      }
      if (lock) {
        await q(supabase.from('consultations').update({ status: 'locked' }).eq('id', id))
        if (c.appointment_id) await q(supabase.from('appointments').update({ status: 'completed' }).eq('id', c.appointment_id))
        notify(t('Consultation completed.'))
        nav(`/patients/${c.patient_id}`)
        return
      }
      notify(t('Saved.'))
      load()
    } catch (e) { fail(e) }
    setBusy(false)
  }

  async function addCorrection() {
    if (!correction.trim()) return
    try {
      await q(supabase.from('consultation_corrections').insert({ clinic_id: c.clinic_id, consultation_id: id, note: correction, created_by: me.id }))
      setCorrection(''); load()
    } catch (e) { fail(e) }
  }

  const ta = (k, label, rows = 2) => (
    <Field label={t(label)} wide>
      {editable ? <textarea rows={rows} value={c[k] || ''} onChange={set(k)} /> : <div className="readonly">{c[k] || '—'}</div>}
    </Field>
  )

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="muted small"><Link to={`/patients/${patient.id}`}>{patient.full_name}</Link> · #{patient.file_no} · {patient.birth_date ? `${age(patient.birth_date)} ${t('years')}` : ''}</div>
          <h1>{t('Consultation')} <Status value={c.status} /></h1>
          <p className="muted">{fmtDateTime(c.created_at, lang)} · {name(staffList.find((s) => s.id === c.doctor_id), 'full_name')}{c.locked_at ? ` · ${t('locked')} ${fmtDateTime(c.locked_at, lang)}` : ''}</p>
        </div>
        {editable && (
          <div className="row">
            <Busy busy={busy} className="btn ghost" onClick={() => save(false)}>{t('Save draft')}</Busy>
            <Busy busy={busy} className="btn primary" onClick={() => save(true)}>{t('Complete & lock')}</Busy>
          </div>
        )}
      </div>

      {alerts.length > 0 && <div className="alerts big">{alerts.map((a) => <span key={a.id} className={'alert ' + a.level}>{a.label}</span>)}</div>}
      {!mine && !locked && <div className="banner">{t('Only the doctor who started this consultation can edit it.')}</div>}

      <div className="consult-grid">
        <div>
          <div className="card grid2">
            {ta('complaint', 'Complaint')}
            {ta('history', 'Medical history')}
            {ta('examination', 'Examination', 3)}
            {ta('diagnosis', 'Diagnosis')}
            {ta('treatment', 'Treatment', 3)}
          </div>

          <div className="card">
            <h3>{t('Vitals')}</h3>
            <div className="grid4">
              {[['bp', 'Blood pressure', '120/80'], ['pulse', 'Pulse', 'bpm'], ['temp', 'Temperature', '°C'], ['weight', 'Weight', 'kg']].map(([k, l, ph]) => (
                <Field key={k} label={t(l)}>{editable ? <input value={c.vitals?.[k] || ''} placeholder={ph} onChange={setVital(k)} /> : <div className="readonly">{c.vitals?.[k] || '—'}</div>}</Field>
              ))}
            </div>
          </div>

          {isPhysio && (
            <div className="card">
              <h3>{t('Physiotherapy')}</h3>
              <Field label={`${t('Pain score')}: ${sd.pain ?? '—'} / 10`} wide>
                {editable ? <input type="range" min="0" max="10" value={sd.pain ?? 0} onChange={(e) => setSd('pain', Number(e.target.value))} /> : null}
              </Field>
              <RowsEditor label={t('Range of motion')} rows={sd.rom || []} editable={editable} onChange={(v) => setSd('rom', v)}
                cols={[['joint', t('Joint'), 'Shoulder R'], ['movement', t('Movement'), 'Flexion'], ['degrees', t('Degrees'), '°', 'number']]} />
              <RowsEditor label={t('Exercises')} rows={sd.exercises || []} editable={editable} onChange={(v) => setSd('exercises', v)}
                cols={[['name', t('Exercise'), 'Wall climb'], ['sets', t('Sets'), '3', 'number'], ['reps', t('Reps'), '10', 'number']]} />
              <div className="grid2">
                <Field label={t('Home program')} wide>{editable ? <textarea rows={2} value={sd.home_program || ''} onChange={(e) => setSd('home_program', e.target.value)} /> : <div className="readonly">{sd.home_program || '—'}</div>}</Field>
                <Field label={t('Outcome tool')}>{editable ? <input value={sd.outcome_tool || ''} placeholder="SPADI, Oswestry, KOOS" onChange={(e) => setSd('outcome_tool', e.target.value)} /> : <div className="readonly">{sd.outcome_tool || '—'}</div>}</Field>
                <Field label={t('Outcome score')}>{editable ? <input type="number" value={sd.outcome_score ?? ''} onChange={(e) => setSd('outcome_score', e.target.value === '' ? null : Number(e.target.value))} /> : <div className="readonly">{sd.outcome_score ?? '—'}</div>}</Field>
              </div>
            </div>
          )}

          <div className="card">
            <h3>{t('Prescription')}</h3>
            {rx.map((r) => (
              <ol key={r.id} className="rx">{(r.items || []).map((it, i) => <li key={i}><b>{it.medicine}</b> {[it.dose, it.frequency, it.duration].filter(Boolean).join(' · ')} {it.instructions && <span className="muted">— {it.instructions}</span>}</li>)}</ol>
            ))}
            {rx.length > 0 && <button className="btn small ghost" onClick={() => printRx(rx, patient, clinic, staffList.find((s) => s.id === c.doctor_id), lang, t)}>{t('Print prescription')}</button>}
            {editable && me?.can_prescribe && (
              <>
                {newRx.map((r, i) => (
                  <div key={i} className="rx-row">
                    {['medicine', 'dose', 'frequency', 'duration', 'instructions'].map((k) => (
                      <input key={k} placeholder={t({ medicine: 'Medicine', dose: 'Dose', frequency: 'How often', duration: 'For how long', instructions: 'Instructions' }[k])}
                        value={r[k]} onChange={(e) => setNewRx(newRx.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                    ))}
                  </div>
                ))}
                <button className="link" onClick={() => setNewRx([...newRx, { ...EMPTY_RX }])}>+ {t('Add medicine')}</button>
                <p className="muted small">{t('Medicines are saved with the consultation.')}</p>
              </>
            )}
            {editable && !me?.can_prescribe && <p className="muted small">{t('You are not set up to prescribe.')}</p>}
          </div>

          <div className="card grid2">
            <Field label={t('Follow-up date')}>{editable ? <input type="date" value={c.follow_up_on || ''} onChange={set('follow_up_on')} /> : <div className="readonly">{c.follow_up_on ? fmtDate(c.follow_up_on, lang) : '—'}</div>}</Field>
          </div>

          <FilesTab patient={patient} consultationId={id} />

          {locked && (
            <div className="card">
              <h3>{t('Corrections')}</h3>
              {corrections.length === 0 && <p className="muted">{t('No corrections.')}</p>}
              {corrections.map((x) => <div key={x.id} className="correction"><span className="muted small">{fmtDateTime(x.created_at, lang)} · {name(staffList.find((s) => s.id === x.created_by), 'full_name')}</span><div>{x.note}</div></div>)}
              <div className="row">
                <input className="grow" placeholder={t('Add a correction note')} value={correction} onChange={(e) => setCorrection(e.target.value)} />
                <button className="btn" onClick={addCorrection}>{t('Add')}</button>
              </div>
            </div>
          )}
        </div>

        <aside>
          <div className="card">
            <h3>{t('Previous visits')}</h3>
            {history.length === 0 ? <p className="muted">{t('First visit.')}</p> : history.map((h) => (
              <Link key={h.id} to={`/consult/${h.id}`} className="hist">
                <span className="muted small">{fmtDate(h.created_at, lang)}</span>
                <b>{h.diagnosis || '—'}</b>
                {h.specialty_data?.pain != null && <span className="small">{t('Pain')} {h.specialty_data.pain}/10{h.specialty_data.outcome_score != null ? ` · ${h.specialty_data.outcome_tool || ''} ${h.specialty_data.outcome_score}` : ''}</span>}
              </Link>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

function RowsEditor({ label, rows, cols, editable, onChange }) {
  const { t } = useApp()
  return (
    <div className="rows-editor">
      <div className="field-label">{label}</div>
      {rows.length === 0 && !editable && <div className="muted">—</div>}
      {rows.map((r, i) => (
        <div key={i} className="rows-line">
          {cols.map(([k, l, ph, type]) => editable
            ? <input key={k} type={type || 'text'} placeholder={`${l} (${ph})`} value={r[k] ?? ''} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [k]: type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value } : x)))} />
            : <span key={k}>{r[k] ?? ''}{k === 'degrees' ? '°' : ''}</span>)}
          {editable && <button className="icon-btn" onClick={() => onChange(rows.filter((_, j) => j !== i))}>×</button>}
        </div>
      ))}
      {editable && <button className="link" onClick={() => onChange([...rows, {}])}>+ {t('Add row')}</button>}
    </div>
  )
}

function printRx(rx, patient, clinic, doctor, lang, t) {
  const items = rx.flatMap((r) => r.items || [])
  const w = window.open('', '_blank')
  if (!w) return
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m]))
  w.document.write(`<html dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><title>Rx</title><style>body{font-family:system-ui,sans-serif;padding:32px;max-width:700px;margin:auto}h2{margin:0}.m{color:#666}li{margin:8px 0}</style></head><body>
    <h2>${esc(clinic?.name)}</h2><div class="m">${esc(clinic?.address || '')} · ${esc(clinic?.phone || '')}</div><hr>
    <p><b>${esc(doctor?.full_name)}</b><br><span class="m">${esc(doctor?.license_no || '')}</span></p>
    <p>${esc(t('Patient'))}: <b>${esc(patient.full_name)}</b> · #${patient.file_no} · ${new Date().toLocaleDateString()}</p>
    <h3>Rx</h3><ol>${items.map((it) => `<li><b>${esc(it.medicine)}</b> ${esc([it.dose, it.frequency, it.duration].filter(Boolean).join(' · '))}<br><span class="m">${esc(it.instructions || '')}</span></li>`).join('')}</ol>
    <br><br><div class="m">${esc(t('Signature'))}: ____________________</div>
    <script>window.print()</script></body></html>`)
  w.document.close()
}
