import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { addDays, cairoDate, dayRange, egp, fmtDate, fmtDateTime, fmtTime, toPiasters } from '../lib/format.js'
import { Busy, Empty, Field, METHODS, MethodLabel, Modal, Spinner, Tabs } from '../components/ui.jsx'
import { NewInvoiceModal, PaymentModal, ReceiptModal } from '../components/Money.jsx'

export default function Finance() {
  const { t, isOwner } = useApp()
  const today = cairoDate()
  const [tab, setTab] = useState('collections')
  const [range, setRange] = useState([today, today])
  const [modal, setModal] = useState(null)
  const [n, setN] = useState(0)
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Finance')}</h1><p className="muted">{t('Money in and out, recorded by hand.')}</p></div>
        <div className="row">
          <button className="btn ghost" onClick={() => setModal('expense')}>{t('Add expense')}</button>
          <button className="btn primary" onClick={() => setModal('charge')}>{t('New charge')}</button>
        </div>
      </div>
      <div className="toolbar">
        {[['Today', today, today], ['Last 7 days', addDays(today, -6), today], ['This month', today.slice(0, 8) + '01', today]].map(([l, a, b]) => (
          <button key={l} className={'pill' + (range[0] === a && range[1] === b ? ' on' : '')} onClick={() => setRange([a, b])}>{t(l)}</button>
        ))}
        <input type="date" value={range[0]} onChange={(e) => setRange([e.target.value, range[1] < e.target.value ? e.target.value : range[1]])} />
        <span className="muted">→</span>
        <input type="date" value={range[1]} onChange={(e) => setRange([range[0], e.target.value])} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        ['collections', t('Collections')], ['charges', t('Charges')], isOwner && ['expenses', t('Expenses')], isOwner && ['summary', t('Summary')],
      ]} />
      {tab === 'collections' && <Collections range={range} key={'c' + n} />}
      {tab === 'charges' && <Charges range={range} key={'i' + n} />}
      {tab === 'expenses' && <Expenses range={range} key={'e' + n} />}
      {tab === 'summary' && <Summary range={range} key={'s' + n} />}
      {modal === 'charge' && <NewInvoiceModal onClose={() => setModal(null)} onSaved={() => { setModal(null); setN(n + 1) }} />}
      {modal === 'expense' && <ExpenseModal onClose={() => setModal(null)} onSaved={() => { setModal(null); setN(n + 1) }} />}
    </div>
  )
}

function Collections({ range }) {
  const { t, lang, clinicId, staffList, name } = useApp()
  const [rows] = useLoad(() => {
    const [a, b] = dayRange(range[0], range[1])
    return q(supabase.from('payments').select('*, patient:patients(id, full_name, file_no), invoice:invoices(invoice_no, description)')
      .eq('clinic_id', clinicId).gte('paid_at', a).lt('paid_at', b).order('paid_at', { ascending: false }))
  }, [clinicId, range[0], range[1]])
  if (!rows) return <Spinner />
  const byMethod = METHODS.map(([m]) => [m, rows.filter((r) => r.method === m).reduce((s, r) => s + r.amount_piasters, 0)])
  const total = rows.reduce((s, r) => s + r.amount_piasters, 0)
  return (
    <>
      <div className="kpis">
        <div className="kpi teal"><span>{t('Total collected')}</span><b>{egp(total, lang)}</b></div>
        {byMethod.map(([m, v]) => <div key={m} className="kpi"><span><MethodLabel m={m} /></span><b>{egp(v, lang)}</b></div>)}
      </div>
      <div className="card">
        {rows.length === 0 ? <Empty>{t('No payments in this period.')}</Empty> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>{t('Time')}</th><th>{t('Patient')}</th><th>{t('Charge')}</th><th>{t('Method')}</th><th>{t('Reference')}</th><th>{t('By')}</th><th className="end">{t('Amount')}</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}>
                <td className="num">{range[0] === range[1] ? fmtTime(p.paid_at, lang) : fmtDateTime(p.paid_at, lang)}</td>
                <td><Link to={`/patients/${p.patient.id}`}>{p.patient.full_name}</Link></td>
                <td>#{p.invoice.invoice_no} · {p.invoice.description}</td>
                <td><MethodLabel m={p.method} />{p.is_refund && <span className="chip red">{t('Refund')}</span>}</td>
                <td className="muted">{p.reference}</td>
                <td className="muted">{name(staffList.find((s) => s.id === p.received_by), 'full_name')}</td>
                <td className={'num end' + (p.amount_piasters < 0 ? ' due' : '')}>{egp(p.amount_piasters, lang)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  )
}

function Charges({ range }) {
  const { t, lang, clinicId, isOwner } = useApp()
  const [dueOnly, setDueOnly] = useState(true)
  const [modal, setModal] = useState(null)
  const [rows, reload] = useLoad(async () => {
    let qy = supabase.from('invoice_balances').select('*').eq('clinic_id', clinicId)
    if (dueOnly) qy = qy.gt('due_piasters', 0)
    else { const [a, b] = dayRange(range[0], range[1]); qy = qy.gte('created_at', a).lt('created_at', b) }
    const inv = await q(qy.order('created_at', { ascending: false }).limit(200))
    const ids = [...new Set(inv.map((i) => i.patient_id))]
    const pats = ids.length ? await q(supabase.from('patients').select('id, full_name, file_no').in('id', ids)) : []
    return inv.map((i) => ({ ...i, patient: pats.find((p) => p.id === i.patient_id) }))
  }, [clinicId, dueOnly, range[0], range[1]])
  const done = () => { setModal(null); reload() }
  return (
    <div className="card">
      <div className="card-head">
        <label className="check"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> {t('Only unpaid balances (all dates)')}</label>
        {rows && <b>{t('Total due')}: {egp(rows.reduce((s, r) => s + Math.max(0, r.due_piasters), 0), lang)}</b>}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{t('Nothing here.')}</Empty> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>#</th><th>{t('Date')}</th><th>{t('Patient')}</th><th>{t('Description')}</th><th className="end">{t('Total')}</th><th className="end">{t('Paid')}</th><th className="end">{t('Due')}</th><th></th></tr></thead>
          <tbody>{rows.map((i) => (
            <tr key={i.invoice_id} className={i.voided_at ? 'dim' : ''}>
              <td className="num">{i.invoice_no}</td>
              <td className="num">{fmtDate(i.created_at, lang)}</td>
              <td><Link to={`/patients/${i.patient_id}`}>{i.patient?.full_name}</Link></td>
              <td>{i.description}</td>
              <td className="num end">{egp(i.total_piasters, lang)}</td>
              <td className="num end">{egp(i.paid_piasters, lang)}</td>
              <td className={'num end ' + (i.due_piasters > 0 ? 'due' : '')}>{egp(i.due_piasters, lang)}</td>
              <td className="row-actions">
                {!i.voided_at && i.due_piasters > 0 && <button className="btn small primary" onClick={() => setModal({ type: 'pay', i })}>{t('Pay')}</button>}
                <button className="btn small ghost" onClick={() => setModal({ type: 'receipt', i })}>{t('Receipt')}</button>
                {isOwner && !i.voided_at && i.paid_piasters > 0 && <button className="btn small ghost" onClick={() => setModal({ type: 'refund', i })}>{t('Refund')}</button>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {modal?.type === 'pay' && <PaymentModal invoice={modal.i} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'refund' && <PaymentModal invoice={modal.i} refund onClose={() => setModal(null)} onSaved={done} />}
      {modal?.type === 'receipt' && <ReceiptModal invoice={modal.i} patient={modal.i.patient} onClose={() => setModal(null)} />}
    </div>
  )
}

function Expenses({ range }) {
  const { t, lang, clinicId } = useApp()
  const [rows] = useLoad(() => q(supabase.from('expenses').select('*').eq('clinic_id', clinicId).gte('spent_on', range[0]).lte('spent_on', range[1]).order('spent_on', { ascending: false })), [clinicId, range[0], range[1]])
  if (!rows) return <Spinner />
  const cats = Object.entries(rows.reduce((m, r) => ({ ...m, [r.category]: (m[r.category] || 0) + r.amount_piasters }), {})).sort((a, b) => b[1] - a[1])
  return (
    <>
      <div className="kpis">
        <div className="kpi red"><span>{t('Total expenses')}</span><b>{egp(rows.reduce((s, r) => s + r.amount_piasters, 0), lang)}</b></div>
        {cats.slice(0, 4).map(([c, v]) => <div key={c} className="kpi"><span>{t(c)}</span><b>{egp(v, lang)}</b></div>)}
      </div>
      <div className="card">
        {rows.length === 0 ? <Empty>{t('No expenses in this period.')}</Empty> : (
          <table className="table">
            <thead><tr><th>{t('Date')}</th><th>{t('Category')}</th><th>{t('Description')}</th><th>{t('Method')}</th><th className="end">{t('Amount')}</th></tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id}><td className="num">{fmtDate(e.spent_on, lang)}</td><td>{t(e.category)}</td><td>{e.description}</td><td><MethodLabel m={e.method} /></td><td className="num end">{egp(e.amount_piasters, lang)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  )
}

function Summary({ range }) {
  const { t, lang, clinicId } = useApp()
  const [s] = useLoad(() => q(supabase.rpc('clinic_stats', { c: clinicId, d_from: range[0], d_to: range[1] })), [clinicId, range[0], range[1]])
  if (!s) return <Spinner />
  const net = (s.income || 0) - (s.expenses || 0)
  return (
    <div className="card">
      <table className="table summary">
        <tbody>
          <tr><td>{t('Collected from patients')}</td><td className="num end">{egp(s.income, lang)}</td></tr>
          <tr><td>{t('Expenses')}</td><td className="num end">− {egp(s.expenses, lang)}</td></tr>
          <tr className="total"><td>{t('Income less expenses')}</td><td className={'num end ' + (net < 0 ? 'due' : 'ok')}>{egp(net, lang)}</td></tr>
          <tr><td className="muted">{t('Unpaid balances today (all dates)')}</td><td className="num end muted">{egp(s.outstanding, lang)}</td></tr>
        </tbody>
      </table>
      <p className="muted small">{t('Cash-based view of money in and out. Not an accounting profit statement.')}</p>
    </div>
  )
}

function ExpenseModal({ onClose, onSaved }) {
  const { t, clinicId, me, fail, notify } = useApp()
  const [cats] = useLoad(() => q(supabase.from('expense_categories').select('*').eq('clinic_id', clinicId).order('name')), [clinicId])
  const [v, setV] = useState({ category: '', description: '', method: 'cash', amount: '', spent_on: cairoDate() })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  async function save(e) {
    e.preventDefault(); setBusy(true)
    try {
      await q(supabase.from('expenses').insert({
        clinic_id: clinicId, category: v.category || cats?.[0]?.name || 'Other', description: v.description || null,
        method: v.method, amount_piasters: toPiasters(v.amount), spent_on: v.spent_on, created_by: me?.id,
      }))
      notify(t('Expense saved.'))
      onSaved()
    } catch (err) { fail(err) }
    setBusy(false)
  }
  return (
    <Modal title={t('Add expense')} onClose={onClose}>
      <form onSubmit={save} className="grid2">
        <Field label={t('Category')}>
          <select value={v.category} onChange={set('category')}>{(cats || []).map((c) => <option key={c.id} value={c.name}>{t(c.name)}</option>)}<option value="Other">{t('Other')}</option></select>
        </Field>
        <Field label={t('Date')}><input type="date" value={v.spent_on} onChange={set('spent_on')} required /></Field>
        <Field label={t('Description')} wide><input value={v.description} onChange={set('description')} /></Field>
        <Field label={t('Amount (EGP)')}><input type="number" min="0.01" step="0.01" value={v.amount} onChange={set('amount')} required autoFocus /></Field>
        <Field label={t('Payment method')}><select value={v.method} onChange={set('method')}>{METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></Field>
        <div className="actions wide"><button type="button" className="btn ghost" onClick={onClose}>{t('Cancel')}</button><Busy busy={busy} className="btn primary">{t('Save expense')}</Busy></div>
      </form>
    </Modal>
  )
}
