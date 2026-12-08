import { useEffect, useState } from 'react'
import { useApp } from '../lib/app.jsx'

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, children, hint, wide }) {
  return (
    <label className={'field' + (wide ? ' wide' : '')}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.filter(Boolean).map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  )
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>
}

export function Spinner() {
  return <div className="spinner" aria-label="Loading" />
}

export function Toast() {
  const { toast, clearToast } = useApp()
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(clearToast, toast.type === 'error' ? 7000 : 3000)
    return () => clearTimeout(id)
  }, [toast])
  if (!toast) return null
  return <div className={'toast ' + toast.type} onClick={clearToast} role="status">{toast.text}</div>
}

const STATUS_CLASS = {
  reserved: 'blue', waiting: 'amber', in_consultation: 'teal', completed: 'green', cancelled: 'grey', no_show: 'red',
  active: 'green', pending: 'amber', suspended: 'red', stopped: 'grey', open: 'amber', locked: 'green',
  sent: 'blue', delivered: 'teal', read: 'green', failed: 'red',
}
const STATUS_LABEL = {
  reserved: 'Reserved', waiting: 'Waiting', in_consultation: 'In consultation', completed: 'Completed',
  cancelled: 'Cancelled', no_show: 'No-show', active: 'Active', pending: 'Pending', suspended: 'Suspended',
  stopped: 'Stopped', open: 'Draft', locked: 'Completed', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed',
}
export function Status({ value }) {
  const { t } = useApp()
  return <span className={'chip ' + (STATUS_CLASS[value] || 'grey')}>{t(STATUS_LABEL[value] || value)}</span>
}

export function useForm(initial) {
  const [v, setV] = useState(initial)
  const bind = (k, type) => ({
    value: v[k] ?? (type === 'checkbox' ? undefined : ''),
    checked: type === 'checkbox' ? !!v[k] : undefined,
    onChange: (e) => setV((o) => ({ ...o, [k]: type === 'checkbox' ? e.target.checked : e.target.value })),
  })
  return [v, setV, bind]
}

export function Busy({ busy, children, ...p }) {
  return <button disabled={busy || p.disabled} {...p}>{busy ? '…' : children}</button>
}

export const METHODS = [['cash', 'Cash'], ['pos', 'POS card'], ['instapay', 'InstaPay'], ['bank_transfer', 'Bank transfer']]
export function MethodLabel({ m }) {
  const { t } = useApp()
  return t((METHODS.find((x) => x[0] === m) || [m, m])[1])
}

export function Logo({ size = 30 }) {
  return (
    <span className="brand">
      <img src="./logo-mark.svg" width={size} height={size} alt="" />
      <span className="brand-word">ArkClinic</span>
    </span>
  )
}
