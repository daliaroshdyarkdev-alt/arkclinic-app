import { useEffect, useMemo, useState } from 'react'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { cairoDate, cairoHHMM, cairoToISO, dayRange, fmtDate, normalizeAr, weekdayOf } from '../lib/format.js'
import { Busy, Field, Modal } from './ui.jsx'
import { sendWhatsApp } from './WhatsApp.jsx'
import { NewPatientModal } from '../pages/Patients.jsx'

// Patient search box used by booking and finance forms
export function PatientPicker({ value, onChange, autoFocus }) {
  const { t, clinicId } = useApp()
  const [text, setText] = useState('')
  const [list, setList] = useState([])
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    if (!text.trim()) { setList([]); return }
    const id = setTimeout(async () => {
      const s = normalizeAr(text)
      const { data } = await supabase.from('patients').select('id, full_name, phone, file_no, whatsapp_consent, preferred_lang')
        .eq('clinic_id', clinicId).is('archived_at', null).ilike('search_text', `%${s}%`).limit(8)
      setList(data || [])
    }, 250)
    return () => clearTimeout(id)
  }, [text])
  if (value) {
    return (
      <div className="picked">
        <b>{value.full_name}</b> <span className="muted">#{value.file_no} · {value.phone}</span>
        <button type="button" className="link" onClick={() => onChange(null)}>{t('Change')}</button>
      </div>
    )
  }
  return (
    <div className="picker">
      <input autoFocus={autoFocus} placeholder={t('Search name, phone or file number')} value={text} onChange={(e) => setText(e.target.value)} />
      {list.length > 0 && (
        <div className="picker-list">
          {list.map((p) => (
            <button type="button" key={p.id} onClick={() => { onChange(p); setText('') }}>
              <b>{p.full_name}</b> <span className="muted">#{p.file_no} · {p.phone}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className="link" onClick={() => setAdding(true)}>+ {t('New patient')}</button>
      {adding && <NewPatientModal initialName={text} onClose={() => setAdding(false)} onSaved={(p) => { setAdding(false); onChange(p) }} />}
    </div>
  )
}

// mode: 'new' | 'walkin' | 'reschedule'
export function BookingModal({ mode = 'new', appointment, patient: presetPatient, date, onClose, onSaved }) {
  const { t, lang, clinicId, doctors, me, name, clinic, staffList, notify, fail, isDoctor } = useApp()
  const [patient, setPatient] = useState(presetPatient || appointment?.patient || null)
  const [doctorId, setDoctorId] = useState(appointment?.doctor_id || (isDoctor && me ? me.id : doctors[0]?.id) || '')
  const [serviceId, setServiceId] = useState(appointment?.service_id || '')
  const [packageId, setPackageId] = useState(appointment?.package_id || '')
  const [day, setDay] = useState(appointment ? cairoDate(new Date(appointment.starts_at)) : date || cairoDate())
  const [time, setTime] = useState(appointment && !appointment.is_walk_in ? cairoHHMM(appointment.starts_at) : '')
  const [notes, setNotes] = useState(appointment?.notes || '')
  const [notify_, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)

  const [services] = useLoad(() => q(supabase.from('services').select('*').eq('clinic_id', clinicId).eq('active', true).order('name')), [clinicId])
  const [packages] = useLoad(async () => patient ? q(supabase.from('packages').select('*').eq('patient_id', patient.id).eq('status', 'active')) : [], [patient?.id])
  const [dayInfo] = useLoad(async () => {
    if (!doctorId || mode === 'walkin') return null
    const [a, b] = dayRange(day)
    const [sched, booked, off] = await Promise.all([
      q(supabase.from('doctor_schedules').select('*').eq('doctor_id', doctorId).eq('weekday', weekdayOf(day))),
      q(supabase.from('appointments').select('id, starts_at, ends_at').eq('doctor_id', doctorId).gte('starts_at', a).lt('starts_at', b)
        .eq('is_walk_in', false).not('status', 'in', '(cancelled,no_show)')),
      q(supabase.from('time_off').select('*').eq('clinic_id', clinicId).lt('starts_at', b).gt('ends_at', a)),
    ])
    return { sched, booked: booked.filter((x) => x.id !== appointment?.id), off: off.filter((o) => !o.doctor_id || o.doctor_id === doctorId) }
  }, [doctorId, day, mode])

  const service = services?.find((s) => s.id === serviceId)
  const duration = service?.duration_min || 30

  useEffect(() => {
    if (!serviceId && services?.length) setServiceId(services[0].id)
  }, [services])
  useEffect(() => {
    const pk = packages?.find((p) => p.id === packageId)
    if (pk?.service_id) setServiceId(pk.service_id)
    if (pk?.doctor_id && !appointment) setDoctorId(pk.doctor_id)
  }, [packageId])

  const slots = useMemo(() => {
    if (!dayInfo) return []
    const out = []
    const now = Date.now()
    for (const s of dayInfo.sched) {
      let [h, m] = s.starts_at.slice(0, 5).split(':').map(Number)
      const [eh, em] = s.ends_at.slice(0, 5).split(':').map(Number)
      while (h * 60 + m + duration <= eh * 60 + em) {
        const hhmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
        const st = new Date(cairoToISO(day, hhmm)).getTime(), en = st + duration * 60000
        const clash = dayInfo.booked.some((b) => st < new Date(b.ends_at).getTime() && en > new Date(b.starts_at).getTime())
          || dayInfo.off.some((o) => st < new Date(o.ends_at).getTime() && en > new Date(o.starts_at).getTime())
        if (!clash && st > now - 15 * 60000) out.push(hhmm)
        m += 15; if (m >= 60) { h++; m -= 60 }
      }
    }
    return out
  }, [dayInfo, duration, day])

  const offToday = dayInfo?.off?.length > 0
  const noSchedule = dayInfo && dayInfo.sched.length === 0

  async function save(e) {
    e.preventDefault()
    if (!patient) return fail(new Error(t('Choose a patient first.')))
    if (mode !== 'walkin' && !time) return fail(new Error(t('Choose a time.')))
    const win = notify_ && mode !== 'walkin' && patient.whatsapp_consent ? window.open('', '_blank') : null
    setBusy(true)
    try {
      const starts = mode === 'walkin' ? new Date().toISOString() : cairoToISO(day, time)
      const ends = mode === 'walkin' ? null : new Date(new Date(starts).getTime() + duration * 60000).toISOString()
      let row
      if (mode === 'reschedule') {
        row = await q(supabase.from('appointments').update({ starts_at: starts, ends_at: ends, doctor_id: doctorId, service_id: serviceId || null, notes })
          .eq('id', appointment.id).select().single())
      } else {
        row = await q(supabase.from('appointments').insert({
          clinic_id: clinicId, patient_id: patient.id, doctor_id: doctorId, service_id: serviceId || null, package_id: packageId || null,
          starts_at: starts, ends_at: ends, is_walk_in: mode === 'walkin', status: mode === 'walkin' ? 'waiting' : 'reserved',
          arrived_at: mode === 'walkin' ? new Date().toISOString() : null, notes, created_by: me?.id,
        }).select().single())
      }
      notify(mode === 'reschedule' ? t('Booking moved.') : mode === 'walkin' ? t('Walk-in added to the queue.') : t('Booking saved.'))
      if (notify_ && mode !== 'walkin' && patient.whatsapp_consent) {
        await sendWhatsApp({ kind: mode === 'reschedule' ? 'reschedule' : 'confirmation', appointment: row, patient, clinic, doctor: staffList.find((s) => s.id === doctorId), me, lang, t, win })
      }
      onSaved?.(row)
    } catch (err) { win?.close(); fail(err) }
    setBusy(false)
  }

  const title = { new: t('New booking'), walkin: t('Add walk-in'), reschedule: t('Reschedule') }[mode]
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Patient')} wide>
          {mode === 'reschedule' ? <div className="picked"><b>{patient?.full_name}</b></div> : <PatientPicker value={patient} onChange={setPatient} autoFocus />}
        </Field>
        <Field label={t('Doctor')}>
          <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} required>
            {doctors.map((d) => <option key={d.id} value={d.id}>{name(d, 'full_name')}</option>)}
          </select>
        </Field>
        <Field label={t('Service')}>
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {(services || []).map((s) => <option key={s.id} value={s.id}>{name(s)} · {s.duration_min} {t('min')}</option>)}
          </select>
        </Field>
        {mode !== 'reschedule' && packages?.length > 0 && (
          <Field label={t('Session package')} wide>
            <select value={packageId} onChange={(e) => setPackageId(e.target.value)}>
              <option value="">{t('Not part of a package')}</option>
              {packages.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sessions_used}/{p.sessions_total}</option>)}
            </select>
          </Field>
        )}
        {mode !== 'walkin' && (
          <>
            <Field label={t('Date')}><input type="date" value={day} min={cairoDate()} onChange={(e) => { setDay(e.target.value); setTime('') }} required /></Field>
            <Field label={t('Time')}>
              <input type="time" step="300" value={time} onChange={(e) => setTime(e.target.value)} required />
            </Field>
            <div className="field wide">
              {offToday && <div className="warn">{t('Doctor or clinic is off on part of this day.')}</div>}
              {noSchedule && <div className="warn">{t('This doctor has no working hours on')} {fmtDate(day, lang)}.</div>}
              {slots.length > 0 && (
                <div className="slots">
                  {slots.map((s) => <button type="button" key={s} className={'slot' + (s === time ? ' on' : '')} onClick={() => setTime(s)}>{s}</button>)}
                </div>
              )}
            </div>
          </>
        )}
        <Field label={t('Notes')} wide><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {mode !== 'walkin' && patient && (
          <label className="check wide">
            <input type="checkbox" checked={notify_ && patient.whatsapp_consent} disabled={!patient.whatsapp_consent} onChange={(e) => setNotify(e.target.checked)} />
            {patient.whatsapp_consent ? t('Send WhatsApp confirmation') : t('No WhatsApp consent on file')}
          </label>
        )}
        <div className="actions wide">
          <button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button>
          <Busy busy={busy} className="btn primary" type="submit">{mode === 'walkin' ? t('Add to queue') : t('Save booking')}</Busy>
        </div>
      </form>
    </Modal>
  )
}
