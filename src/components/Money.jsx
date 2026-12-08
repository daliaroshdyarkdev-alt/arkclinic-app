import { useEffect, useState } from 'react'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { egp, fmtDateTime, toPiasters } from '../lib/format.js'
import { Busy, Field, METHODS, MethodLabel, Modal } from './ui.jsx'
import { PatientPicker } from './Booking.jsx'

// Create a charge (invoice) for a service, a package or a visit; optionally take payment straight away
export function NewInvoiceModal({ patient: presetPatient, appointment, pkg, onClose, onSaved }) {
  const { t, lang, clinicId, me, name, fail, notify } = useApp()
  const [patient, setPatient] = useState(presetPatient || appointment?.patient || null)
  const [kind, setKind] = useState(pkg ? 'package' : 'service')
  const [serviceId, setServiceId] = useState(appointment?.service_id || '')
  const [packageId, setPackageId] = useState(pkg?.id || '')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [payNow, setPayNow] = useState('')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)

  const [services] = useLoad(() => q(supabase.from('services').select('*').eq('clinic_id', clinicId).eq('active', true).order('name')), [clinicId])
  const [packages] = useLoad(async () => patient ? q(supabase.from('packages').select('*').eq('patient_id', patient.id).neq('status', 'stopped')) : [], [patient?.id])

  useEffect(() => {
    if (kind === 'service') {
      const s = services?.find((x) => x.id === serviceId) || (!serviceId && services?.[0])
      if (s) { if (!serviceId) setServiceId(s.id); setDescription(name(s)); setAmount(String(s.price_piasters / 100)) }
    }
    if (kind === 'package') {
      const p = packages?.find((x) => x.id === packageId)
      if (p) { setDescription(p.name); setAmount(String(p.price_piasters / 100)) }
    }
  }, [kind, serviceId, packageId, services, packages])

  async function save(e) {
    e.preventDefault()
    if (!patient) return fail(new Error(t('Choose a patient first.')))
    setBusy(true)
    try {
      const inv = await q(supabase.from('invoices').insert({
        clinic_id: clinicId, patient_id: patient.id, appointment_id: appointment?.id || null,
        package_id: kind === 'package' ? packageId || null : null, service_id: kind === 'service' ? serviceId || null : null,
        description: description || t('Charge'), total_piasters: toPiasters(amount), created_by: me?.id,
      }).select().single())
      const pay = toPiasters(payNow)
      if (pay > 0) {
        await q(supabase.from('payments').insert({
          clinic_id: clinicId, invoice_id: inv.id, patient_id: patient.id, method, amount_piasters: pay, reference: reference || null, received_by: me?.id,
        }))
      }
      notify(t('Charge saved.'))
      onSaved?.(inv)
    } catch (err) { fail(err) }
    setBusy(false)
  }

  return (
    <Modal title={t('New charge')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Patient')} wide>
          {presetPatient || appointment ? <div className="picked"><b>{patient?.full_name}</b></div> : <PatientPicker value={patient} onChange={setPatient} autoFocus />}
        </Field>
        <Field label={t('For')}>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="service">{t('Service')}</option>
            <option value="package">{t('Session package')}</option>
            <option value="other">{t('Other')}</option>
          </select>
        </Field>
        {kind === 'service' && (
          <Field label={t('Service')}>
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              {(services || []).map((s) => <option key={s.id} value={s.id}>{name(s)} · {egp(s.price_piasters, lang)}</option>)}
            </select>
          </Field>
        )}
        {kind === 'package' && (
          <Field label={t('Session package')}>
            <select value={packageId} onChange={(e) => setPackageId(e.target.value)} required>
              <option value="">—</option>
              {(packages || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <Field label={t('Description')} wide><input value={description} onChange={(e) => setDescription(e.target.value)} required /></Field>
        <Field label={t('Amount (EGP)')}><input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <Field label={t('Paid now (EGP)')} hint={t('Leave empty if the patient pays later.')}><input type="number" min="0" step="0.01" value={payNow} onChange={(e) => setPayNow(e.target.value)} /></Field>
        {toPiasters(payNow) > 0 && <>
          <Field label={t('Payment method')}>
            <select value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
          </Field>
          <Field label={t('Reference')}><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t('Receipt or transfer number')} /></Field>
        </>}
        <div className="actions wide">
          <button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button>
          <Busy busy={busy} className="btn primary" type="submit">{t('Save charge')}</Busy>
        </div>
      </form>
    </Modal>
  )
}

// Record a payment or (owner only) a refund against a charge
export function PaymentModal({ invoice, refund, onClose, onSaved }) {
  const { t, lang, clinicId, me, fail, notify } = useApp()
  const [amount, setAmount] = useState(String(Math.abs(refund ? invoice.paid_piasters : invoice.due_piasters) / 100))
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const p = toPiasters(amount)
      const row = await q(supabase.from('payments').insert({
        clinic_id: clinicId, invoice_id: invoice.invoice_id, patient_id: invoice.patient_id, method,
        amount_piasters: refund ? -p : p, is_refund: !!refund, reference: reference || null, note: note || null, received_by: me?.id,
      }).select().single())
      notify(refund ? t('Refund recorded.') : t('Payment recorded.'))
      onSaved?.(row)
    } catch (err) { fail(err) }
    setBusy(false)
  }
  return (
    <Modal title={refund ? t('Refund') : t('Record payment')} onClose={onClose}>
      <p className="muted">#{invoice.invoice_no} · {invoice.description} · {t('Due')}: {egp(invoice.due_piasters, lang)}</p>
      <form onSubmit={save} className="grid2">
        <Field label={t('Amount (EGP)')}><input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus /></Field>
        <Field label={t('Payment method')}>
          <select value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        </Field>
        <Field label={t('Reference')}><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t('Receipt or transfer number')} /></Field>
        <Field label={t('Note')}><input value={note} onChange={(e) => setNote(e.target.value)} required={!!refund} /></Field>
        <div className="actions wide">
          <button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button>
          <Busy busy={busy} className="btn primary" type="submit">{refund ? t('Record refund') : t('Record payment')}</Busy>
        </div>
      </form>
    </Modal>
  )
}

// Printable receipt for one charge and its payments
export function ReceiptModal({ invoice, patient, onClose }) {
  const { t, lang, clinic, name } = useApp()
  const [pays] = useLoad(() => q(supabase.from('payments').select('*').eq('invoice_id', invoice.invoice_id).order('paid_at')), [invoice.invoice_id])
  return (
    <Modal title={t('Receipt')} onClose={onClose}>
      <div className="receipt" id="print-area">
        <div className="receipt-head">
          <div><b>{name(clinic)}</b><div className="small">{clinic?.address}</div><div className="small">{clinic?.phone}</div></div>
          <div className="end"><b>{t('Receipt')} #{invoice.invoice_no}</b><div className="small">{fmtDateTime(invoice.created_at, lang)}</div></div>
        </div>
        <p>{t('Patient')}: <b>{patient?.full_name}</b> {patient?.file_no ? `· #${patient.file_no}` : ''}</p>
        <table className="table">
          <tbody>
            <tr><td>{invoice.description}</td><td className="num end">{egp(invoice.total_piasters, lang)}</td></tr>
            {(pays || []).map((p) => (
              <tr key={p.id}><td className="muted">{p.is_refund ? t('Refund') : t('Paid')} · <MethodLabel m={p.method} /> · {fmtDateTime(p.paid_at, lang)}</td><td className="num end">{egp(-p.amount_piasters, lang)}</td></tr>
            ))}
            <tr className="total"><td>{t('Balance due')}</td><td className="num end">{egp(invoice.due_piasters, lang)}</td></tr>
          </tbody>
        </table>
        <p className="small muted">{t('Prices include VAT.')}</p>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => window.print()}>{t('Print')}</button>
      </div>
    </Modal>
  )
}
