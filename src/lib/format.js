export const TZ = 'Africa/Cairo'

export function egp(piasters, lang = 'en') {
  const v = (Number(piasters) || 0) / 100
  const n = v.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 })
  return lang === 'ar' ? `${n} ج.م` : `EGP ${n}`
}
export const toPiasters = (egpValue) => Math.round(Number(egpValue || 0) * 100)

// 'YYYY-MM-DD' for a Date in Cairo
export function cairoDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}
// Cairo local date + 'HH:MM' → ISO timestamp (handles Egypt's summer time)
export function cairoToISO(ymd, hhmm) {
  const [y, m, d] = ymd.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  const offset = tzOffsetMinutes(new Date(guess))
  return new Date(guess - offset * 60000).toISOString()
}
function tzOffsetMinutes(date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date)
  const g = (t) => Number(parts.find((p) => p.type === t).value)
  const asUTC = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'))
  return (asUTC - date.getTime()) / 60000
}
// Day range [start, end) in ISO for Cairo dates
export function dayRange(fromYmd, toYmd = fromYmd) {
  return [cairoToISO(fromYmd, '00:00'), cairoToISO(addDays(toYmd, 1), '00:00')]
}
export function fmtTime(iso, lang = 'en') {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
}
export function fmtDate(isoOrYmd, lang = 'en') {
  if (!isoOrYmd) return ''
  const d = isoOrYmd.length === 10 ? new Date(isoOrYmd + 'T12:00:00Z') : new Date(isoOrYmd)
  return d.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })
}
export function fmtDateTime(iso, lang) {
  return iso ? `${fmtDate(iso, lang)} · ${fmtTime(iso, lang)}` : ''
}
export function cairoHHMM(iso) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
}
export function weekdayOf(ymd) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = Sunday
}
export function age(birth) {
  if (!birth) return ''
  const b = new Date(birth), n = new Date()
  let a = n.getFullYear() - b.getFullYear()
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--
  return a
}

// Arabic-friendly search text, same rules as the database
export function normalizeAr(t = '') {
  return t.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase().trim()
}

// Egyptian mobile → international digits for WhatsApp links
export function waNumber(phone = '') {
  let p = String(phone).replace(/\D/g, '')
  if (p.startsWith('00')) p = p.slice(2)
  if (p.startsWith('01') && p.length === 11) p = '2' + p
  return p
}
export function fillTemplate(body, vars) {
  return body.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')
}
export function waLink(phone, text) {
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`
}
