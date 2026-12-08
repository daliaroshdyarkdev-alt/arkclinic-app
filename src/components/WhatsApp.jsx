import { useState } from 'react'
import { supabase, q } from '../lib/supabase.js'
import { useApp } from '../lib/app.jsx'
import { fillTemplate, fmtDate, fmtTime, waLink } from '../lib/format.js'

export const KINDS = [['confirmation', 'Confirmation'], ['reminder', 'Reminder'], ['cancellation', 'Cancellation'], ['reschedule', 'Rescheduled']]

// Opens WhatsApp with the filled template and logs the send (template kind only, never the text)
// Pass win = window.open('', '_blank') from the click itself so pop-up blockers allow it
export async function sendWhatsApp({ kind, appointment, patient, clinic, doctor, me, t, win }) {
  if (!patient.whatsapp_consent) { win?.close(); throw new Error(t('This patient has not agreed to WhatsApp messages.')) }
  if (!patient.phone) { win?.close(); throw new Error(t('This patient has no phone number.')) }
  const lang = patient.preferred_lang || 'ar'
  const rows = await q(supabase.from('message_templates').select('*').eq('kind', kind).eq('lang', lang))
  const tpl = rows.find((r) => r.clinic_id === clinic.id) || rows.find((r) => !r.clinic_id)
  const vars = {
    patient: patient.full_name,
    clinic: (lang === 'ar' && clinic.name_ar) || clinic.name,
    doctor: doctor ? (lang === 'ar' && doctor.full_name_ar) || doctor.full_name : '',
    date: appointment ? fmtDate(appointment.starts_at, lang) : '',
    time: appointment ? fmtTime(appointment.starts_at, lang) : '',
  }
  const text = fillTemplate(tpl?.body || '', vars)
  if (win) win.location.href = waLink(patient.phone, text)
  else window.open(waLink(patient.phone, text), '_blank')
  await q(supabase.from('messages').insert({
    clinic_id: clinic.id, patient_id: patient.id, appointment_id: appointment?.id || null, kind, lang, status: 'sent', sent_by: me?.id,
  }))
}

export function WhatsAppMenu({ appointment, patient, onSent }) {
  const { t, clinic, staffList, me, fail, notify } = useApp()
  const [open, setOpen] = useState(false)
  if (!patient?.whatsapp_consent) return <span className="muted small" title={t('No WhatsApp consent on file')}>—</span>
  return (
    <span className="menu-wrap">
      <button className="btn wa small" onClick={() => setOpen(!open)}>WhatsApp</button>
      {open && (
        <span className="menu" onMouseLeave={() => setOpen(false)}>
          {KINDS.map(([k, label]) => (
            <button key={k} onClick={async () => {
              setOpen(false)
              const win = window.open('', '_blank')
              try {
                await sendWhatsApp({ kind: k, appointment, patient, clinic, doctor: staffList.find((s) => s.id === appointment?.doctor_id), me, t, win })
                notify(t('Message opened in WhatsApp and logged.'))
                onSent?.()
              } catch (e) { fail(e) }
            }}>{t(label)}</button>
          ))}
        </span>
      )}
    </span>
  )
}
