import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useLoad } from '../lib/app.jsx'
import { supabase, q } from '../lib/supabase.js'
import { addDays, cairoDate, dayRange, egp, fmtTime } from '../lib/format.js'
import { MethodLabel, Spinner, Status } from '../components/ui.jsx'

export default function Dashboard() {
  const { t, lang, clinicId, me, name, staffList, isOwner, canMoney, isReception } = useApp()
  const today = cairoDate()
  const [range, setRange] = useState([today, today])
  const [stats] = useLoad(() => q(supabase.rpc('clinic_stats', { c: clinicId, d_from: range[0], d_to: range[1] })), [clinicId, range[0], range[1]])
  const [upcoming] = useLoad(async () => {
    const [a, b] = dayRange(today)
    let qy = supabase.from('appointments').select('id, starts_at, status, is_walk_in, doctor_id, patient:patients(id, full_name), service:services(name, name_ar)')
      .eq('clinic_id', clinicId).gte('starts_at', a).lt('starts_at', b).not('status', 'in', '(cancelled,completed,no_show)').order('starts_at')
    if (!isReception && !isOwner && me) qy = qy.eq('doctor_id', me.id)
    return q(qy.limit(12))
  }, [clinicId, me?.id])

  const presets = [
    ['Today', today, today],
    ['Last 7 days', addDays(today, -6), today],
    ['This month', today.slice(0, 8) + '01', today],
  ]
  const s = stats || {}
  const docName = (id) => name(staffList.find((x) => x.id === id), 'full_name')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('Good day')}{me ? `, ${name(me, 'full_name')}` : ''}</h1>
          <p className="muted">{t("Here's your clinic at a glance.")}</p>
        </div>
        <Link className="btn primary" to="/schedule?new=1">{t('New booking')}</Link>
      </div>

      <div className="toolbar">
        {presets.map(([label, a, b]) => (
          <button key={label} className={'pill' + (range[0] === a && range[1] === b ? ' on' : '')} onClick={() => setRange([a, b])}>{t(label)}</button>
        ))}
        <input type="date" value={range[0]} onChange={(e) => setRange([e.target.value, range[1] < e.target.value ? e.target.value : range[1]])} />
        <span className="muted">→</span>
        <input type="date" value={range[1]} onChange={(e) => setRange([range[0], e.target.value])} />
      </div>

      {!stats ? <Spinner /> : (
        <>
          <div className="kpis">
            <Kpi label={t('Bookings')} value={s.bookings} />
            <Kpi label={t('Waiting now')} value={s.waiting} tone="amber" />
            <Kpi label={t('Completed')} value={s.completed} tone="green" />
            <Kpi label={t('Cancelled / no-show')} value={`${s.cancelled} / ${s.no_show}`} tone="grey" />
            <Kpi label={t('New patients')} value={s.new_patients} />
            <Kpi label={t('Returning patients')} value={s.returning_patients} />
          </div>
          {canMoney && (
            <div className="kpis">
              <Kpi label={t('Collected')} value={egp(s.income, lang)} tone="teal" />
              {isOwner && <Kpi label={t('Expenses')} value={egp(s.expenses, lang)} tone="red" />}
              {isOwner && <Kpi label={t('Income less expenses')} value={egp((s.income || 0) - (s.expenses || 0), lang)} />}
              <Kpi label={t('Outstanding balances')} value={egp(s.outstanding, lang)} tone="amber" />
            </div>
          )}
          {canMoney && s.by_method && Object.keys(s.by_method).length > 0 && (
            <div className="card">
              <h3>{t('Collected by payment method')}</h3>
              <MethodBars data={s.by_method} lang={lang} />
            </div>
          )}
        </>
      )}

      <div className="card">
        <div className="card-head"><h3>{t('Coming up today')}</h3><Link to="/schedule" className="link">{t('Open schedule')}</Link></div>
        {!upcoming ? <Spinner /> : upcoming.length === 0 ? <p className="muted">{t('Nothing else booked today.')}</p> : (
          <table className="table">
            <tbody>
              {upcoming.map((a) => (
                <tr key={a.id}>
                  <td className="num">{a.is_walk_in ? t('Walk-in') : fmtTime(a.starts_at, lang)}</td>
                  <td><Link to={`/patients/${a.patient.id}`}>{a.patient.full_name}</Link></td>
                  <td className="muted">{name(a.service)}</td>
                  <td className="muted">{docName(a.doctor_id)}</td>
                  <td><Status value={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function Kpi({ label, value, tone }) {
  return <div className={'kpi ' + (tone || '')}><span>{label}</span><b>{value ?? 0}</b></div>
}

function MethodBars({ data, lang }) {
  const total = Object.values(data).reduce((a, b) => a + Number(b), 0) || 1
  return (
    <div className="bars">
      {Object.entries(data).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
        <div key={m} className="bar-row">
          <span className="bar-label"><MethodLabel m={m} /></span>
          <span className="bar-track"><span className={'bar-fill m-' + m} style={{ width: `${(v / total) * 100}%` }} /></span>
          <span className="bar-val">{egp(v, lang)}</span>
        </div>
      ))}
    </div>
  )
}
