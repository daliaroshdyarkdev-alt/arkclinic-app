import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { addDays, cairoDate, dayRange, fmtDate, fmtTime } from '../lib/format.js'
import { Empty, Spinner, Status } from '../components/ui.jsx'
import { BookingModal } from '../components/Booking.jsx'
import { WhatsAppMenu, sendWhatsApp } from '../components/WhatsApp.jsx'
import { NewInvoiceModal } from '../components/Money.jsx'

const SELECT = 'id, clinic_id, patient_id, doctor_id, service_id, package_id, starts_at, ends_at, is_walk_in, status, queue_pos, arrived_at, called_at, notes, ' +
  'patient:patients(id, full_name, phone, file_no, whatsapp_consent, preferred_lang), service:services(name, name_ar, price_piasters), package:packages(name, sessions_used, sessions_total)'

export async function startConsultation(appt, me, nav) {
  const existing = await q(supabase.from('consultations').select('id').eq('appointment_id', appt.id).maybeSingle())
  let id = existing?.id
  if (!id) {
    const row = await q(supabase.from('consultations').insert({
      clinic_id: appt.clinic_id, patient_id: appt.patient_id, doctor_id: me.id, appointment_id: appt.id, package_id: appt.package_id,
    }).select('id').single())
    id = row.id
  }
  if (appt.status !== 'in_consultation') await q(supabase.from('appointments').update({ status: 'in_consultation' }).eq('id', appt.id))
  nav(`/consult/${id}`)
}

export default function Schedule() {
  const { t, lang, clinicId, doctors, name, me, isDoctor, isReception, canMoney, fail, notify, clinic, staffList } = useApp()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [day, setDay] = useState(cairoDate())
  const [doctor, setDoctor] = useState(isDoctor && !isReception && me ? me.id : '')
  const [modal, setModal] = useState(params.get('new') ? { mode: 'new' } : null)
  const [invoiceFor, setInvoiceFor] = useState(null)

  useEffect(() => { if (params.get('new')) setParams({}, { replace: true }) }, [])

  const [list, reload] = useLoad(async () => {
    const [a, b] = dayRange(day)
    let qy = supabase.from('appointments').select(SELECT).eq('clinic_id', clinicId).gte('starts_at', a).lt('starts_at', b).order('starts_at')
    if (doctor) qy = qy.eq('doctor_id', doctor)
    return q(qy)
  }, [clinicId, day, doctor])

  // Refresh every 30 s so the front desk and doctors see the same queue
  useEffect(() => { const id = setInterval(reload, 30000); return () => clearInterval(id) }, [])

  async function setStatus(a, status, extra = {}) {
    try {
      await q(supabase.from('appointments').update({ status, ...extra }).eq('id', a.id))
      reload()
    } catch (e) { fail(e) }
  }
  async function cancel(a) {
    if (!confirm(t('Cancel this booking?'))) return
    const win = a.patient.whatsapp_consent && confirm(t('Send a WhatsApp cancellation message?')) ? window.open('', '_blank') : null
    await setStatus(a, 'cancelled')
    if (win) {
      try { await sendWhatsApp({ kind: 'cancellation', appointment: a, patient: a.patient, clinic, doctor: staffList.find((s) => s.id === a.doctor_id), me, t, win }) } catch (e) { fail(e) }
    }
  }
  async function move(a, dir) {
    try { await q(supabase.rpc('move_in_queue', { p_appt: a.id, p_dir: dir })); reload() } catch (e) { fail(e) }
  }
  async function start(a) {
    try { await startConsultation(a, me, nav) } catch (e) { fail(e) }
  }

  const isToday = day === cairoDate()
  const waiting = (list || []).filter((a) => a.status === 'waiting').sort((x, y) => (x.doctor_id + String(x.queue_pos).padStart(4, '0')).localeCompare(y.doctor_id + String(y.queue_pos).padStart(4, '0')))
  const inRoom = (list || []).filter((a) => a.status === 'in_consultation')
  const docName = (id) => name(staffList.find((x) => x.id === id), 'full_name')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('Schedule')}</h1>
          <p className="muted">{fmtDate(day, lang)}</p>
        </div>
        <div className="row">
          <button className="btn ghost" onClick={() => setModal({ mode: 'walkin' })}>{t('Walk-in')}</button>
          <button className="btn primary" onClick={() => setModal({ mode: 'new' })}>{t('New booking')}</button>
        </div>
      </div>

      <div className="toolbar">
        <button className="pill" onClick={() => setDay(addDays(day, -1))}>‹</button>
        <button className={'pill' + (isToday ? ' on' : '')} onClick={() => setDay(cairoDate())}>{t('Today')}</button>
        <button className="pill" onClick={() => setDay(addDays(day, 1))}>›</button>
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        <select value={doctor} onChange={(e) => setDoctor(e.target.value)}>
          <option value="">{t('All doctors')}</option>
          {doctors.map((d) => <option key={d.id} value={d.id}>{name(d, 'full_name')}</option>)}
        </select>
      </div>

      {isToday && (
        <div className="queue-grid">
          <div className="card">
            <h3>{t('Waiting queue')} <span className="count">{waiting.length}</span></h3>
            {waiting.length === 0 ? <p className="muted">{t('No one is waiting.')}</p> : (
              <ol className="queue">
                {waiting.map((a, i) => {
                  const first = i === 0 || waiting[i - 1].doctor_id !== a.doctor_id
                  const last = i === waiting.length - 1 || waiting[i + 1].doctor_id !== a.doctor_id
                  return (
                    <li key={a.id}>
                      {first && !doctor && <div className="queue-doc">{docName(a.doctor_id)}</div>}
                      <div className="queue-row">
                        <span className="qnum">{a.queue_pos}</span>
                        <div className="grow">
                          <Link to={`/patients/${a.patient.id}`}><b>{a.patient.full_name}</b></Link>
                          <div className="muted small">{a.is_walk_in ? t('Walk-in') : fmtTime(a.starts_at, lang)} · {t('arrived')} {fmtTime(a.arrived_at, lang)} · {name(a.service)}</div>
                        </div>
                        <button className="icon-btn" disabled={first} onClick={() => move(a, -1)} aria-label={t('Move up')}>▲</button>
                        <button className="icon-btn" disabled={last} onClick={() => move(a, 1)} aria-label={t('Move down')}>▼</button>
                        {isDoctor
                          ? <button className="btn primary small" onClick={() => start(a)}>{t('Call in')}</button>
                          : <button className="btn small" onClick={() => setStatus(a, 'in_consultation')}>{t('Call in')}</button>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
          <div className="card">
            <h3>{t('With the doctor')} <span className="count">{inRoom.length}</span></h3>
            {inRoom.length === 0 ? <p className="muted">{t('No one is in consultation.')}</p> : inRoom.map((a) => (
              <div key={a.id} className="queue-row">
                <div className="grow">
                  <b>{a.patient.full_name}</b>
                  <div className="muted small">{docName(a.doctor_id)} · {t('since')} {fmtTime(a.called_at, lang)}</div>
                </div>
                {isDoctor && <button className="btn small" onClick={() => start(a)}>{t('Open')}</button>}
                {!isDoctor && <button className="btn small" onClick={() => setStatus(a, 'completed')}>{t('Done')}</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h3>{t('All bookings')}</h3>
        {!list ? <Spinner /> : list.length === 0 ? <Empty>{t('No bookings on this day.')}</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t('Time')}</th><th>{t('Patient')}</th><th>{t('Doctor')}</th><th>{t('Service')}</th><th>{t('Status')}</th><th></th></tr></thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} className={a.status === 'cancelled' ? 'dim' : ''}>
                    <td className="num">{a.is_walk_in ? t('Walk-in') : fmtTime(a.starts_at, lang)}</td>
                    <td>
                      <Link to={`/patients/${a.patient.id}`}>{a.patient.full_name}</Link>
                      {a.package && <div className="muted small">{a.package.name} · {a.package.sessions_used}/{a.package.sessions_total}</div>}
                    </td>
                    <td>{docName(a.doctor_id)}</td>
                    <td>{name(a.service)}</td>
                    <td><Status value={a.status} /></td>
                    <td className="row-actions">
                      {a.status === 'reserved' && <>
                        <button className="btn small primary" onClick={() => setStatus(a, 'waiting')}>{t('Check in')}</button>
                        <button className="btn small ghost" onClick={() => setModal({ mode: 'reschedule', appointment: a })}>{t('Move')}</button>
                        <button className="btn small ghost" onClick={() => setStatus(a, 'no_show')}>{t('No-show')}</button>
                        <button className="btn small ghost" onClick={() => cancel(a)}>{t('Cancel')}</button>
                      </>}
                      {a.status === 'waiting' && <button className="btn small ghost" onClick={() => setStatus(a, 'reserved', { arrived_at: null, queue_pos: null })}>{t('Undo check-in')}</button>}
                      {a.status === 'in_consultation' && !isDoctor && <button className="btn small" onClick={() => setStatus(a, 'completed')}>{t('Done')}</button>}
                      {canMoney && ['waiting', 'in_consultation', 'completed'].includes(a.status) && !a.package_id &&
                        <button className="btn small ghost" onClick={() => setInvoiceFor(a)}>{t('Charge')}</button>}
                      <WhatsAppMenu appointment={a} patient={a.patient} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && <BookingModal {...modal} date={day} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload() }} />}
      {invoiceFor && <NewInvoiceModal appointment={invoiceFor} onClose={() => setInvoiceFor(null)} onSaved={() => { setInvoiceFor(null); notify(t('Charge saved.')) }} />}
    </div>
  )
}
