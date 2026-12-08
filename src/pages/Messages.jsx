import { Link } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { addDays, cairoDate, dayRange, fmtDateTime } from '../lib/format.js'
import { Empty, Spinner, Status } from '../components/ui.jsx'
import { KINDS, sendWhatsApp } from '../components/WhatsApp.jsx'

export default function Messages() {
  const { t, lang, clinicId, fail, clinic, staffList, me, notify } = useApp()
  const tomorrow = addDays(cairoDate(), 1)
  const [log, reloadLog] = useLoad(() => q(supabase.from('messages').select('*, patient:patients(id, full_name)').eq('clinic_id', clinicId).order('sent_at', { ascending: false }).limit(100)), [clinicId])
  const [due, reloadDue] = useLoad(async () => {
    const [a, b] = dayRange(tomorrow)
    const appts = await q(supabase.from('appointments').select('*, patient:patients(id, full_name, phone, whatsapp_consent, preferred_lang)')
      .eq('clinic_id', clinicId).eq('status', 'reserved').gte('starts_at', a).lt('starts_at', b).order('starts_at'))
    const sent = appts.length ? await q(supabase.from('messages').select('appointment_id').eq('kind', 'reminder').in('appointment_id', appts.map((x) => x.id))) : []
    return appts.map((x) => ({ ...x, reminded: sent.some((s) => s.appointment_id === x.id) }))
  }, [clinicId])

  async function remind(a) {
    const win = window.open('', '_blank')
    try {
      await sendWhatsApp({ kind: 'reminder', appointment: a, patient: a.patient, clinic, doctor: staffList.find((s) => s.id === a.doctor_id), me, t, win })
      notify(t('Message opened in WhatsApp and logged.'))
      reloadDue(); reloadLog()
    } catch (e) { fail(e) }
  }
  async function setStatus(m, status) {
    try { await q(supabase.from('messages').update({ status }).eq('id', m.id)); reloadLog() } catch (e) { fail(e) }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>WhatsApp</h1><p className="muted">{t('Messages open in WhatsApp ready to send. Only patients who agreed get messages.')}</p></div>
      </div>
      <div className="card">
        <h3>{t("Tomorrow's reminders")}</h3>
        {!due ? <Spinner /> : due.length === 0 ? <p className="muted">{t('No bookings tomorrow.')}</p> : (
          <table className="table"><tbody>{due.map((a) => (
            <tr key={a.id}>
              <td className="num">{fmtDateTime(a.starts_at, lang)}</td>
              <td><Link to={`/patients/${a.patient.id}`}>{a.patient.full_name}</Link></td>
              <td className="row-actions">
                {!a.patient.whatsapp_consent ? <span className="muted small">{t('No WhatsApp consent on file')}</span>
                  : a.reminded ? <span className="chip green">{t('Reminded')}</span>
                  : <button className="btn wa small" onClick={() => remind(a)}>{t('Send reminder')}</button>}
              </td>
            </tr>
          ))}</tbody></table>
        )}
      </div>
      <div className="card">
        <h3>{t('Sent messages')}</h3>
        <p className="muted small">{t('WhatsApp does not report back to ArkClinic yet. Update the status when you see it in WhatsApp.')}</p>
        {!log ? <Spinner /> : log.length === 0 ? <Empty>{t('No messages yet.')}</Empty> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('Sent')}</th><th>{t('Patient')}</th><th>{t('Message')}</th><th>{t('Status')}</th></tr></thead>
            <tbody>{log.map((m) => (
              <tr key={m.id}>
                <td className="num">{fmtDateTime(m.sent_at, lang)}</td>
                <td><Link to={`/patients/${m.patient.id}`}>{m.patient.full_name}</Link></td>
                <td>{t((KINDS.find((k) => k[0] === m.kind) || [])[1] || m.kind)} · {m.lang === 'ar' ? 'ع' : 'EN'}</td>
                <td>
                  <select className={'status-select'} value={m.status} onChange={(e) => setStatus(m, e.target.value)}>
                    {['sent', 'delivered', 'read', 'failed'].map((s) => <option key={s} value={s}>{t({ sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed' }[s])}</option>)}
                  </select>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  )
}
