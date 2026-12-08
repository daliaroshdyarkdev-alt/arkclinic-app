import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase, q } from './supabase.js'
import { AR } from './ar.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

const LANG_KEY = 'arkclinic-lang'
const CLINIC_KEY = 'arkclinic-clinic'

export function AppProvider({ children }) {
  const [session, setSession] = useState(undefined) // undefined = loading
  const [memberships, setMemberships] = useState([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [clinicId, setClinicId] = useState(localStorage.getItem(CLINIC_KEY))
  const [clinic, setClinic] = useState(null)
  const [staffList, setStaffList] = useState([])
  const [ready, setReady] = useState(false)
  const [lang, setLangState] = useState(
    localStorage.getItem(LANG_KEY) || ((navigator.language || '').startsWith('ar') ? 'ar' : 'en'))
  const [toast, setToast] = useState(null)

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    localStorage.setItem(LANG_KEY, lang)
  }, [lang])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s)
      if (e === 'PASSWORD_RECOVERY') window.location.hash = '#/reset'
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const loadAccess = useCallback(async () => {
    if (!session) { setMemberships([]); setIsAdmin(false); setReady(true); return }
    setReady(false)
    try {
      const [m, admin] = await Promise.all([q(supabase.rpc('my_memberships')), q(supabase.rpc('is_platform_admin'))])
      setMemberships(m || [])
      setIsAdmin(!!admin)
      if (m?.length && !m.find((x) => x.clinic_id === clinicId)) {
        if (m.length === 1) setClinicId(m[0].clinic_id)
        else setClinicId(null)
      }
    } catch (e) {
      setToast({ type: 'error', text: e.message })
    }
    setReady(true)
  }, [session?.user?.id])

  useEffect(() => { if (session !== undefined) loadAccess() }, [session?.user?.id])

  const membership = memberships.find((m) => m.clinic_id === clinicId) || null

  const loadClinic = useCallback(async () => {
    if (!membership) { setClinic(null); setStaffList([]); return }
    const [c, s] = await Promise.all([
      q(supabase.from('clinics').select('*').eq('id', membership.clinic_id).single()),
      q(supabase.from('staff').select('*').eq('clinic_id', membership.clinic_id).order('full_name')),
    ])
    setClinic(c)
    setStaffList(s)
  }, [membership?.clinic_id])

  useEffect(() => { loadClinic().catch((e) => setToast({ type: 'error', text: e.message })) }, [membership?.clinic_id])

  const value = useMemo(() => {
    const t = (s) => (lang === 'ar' ? AR[s] ?? s : s)
    const role = membership?.role
    return {
      session, user: session?.user, ready, isAdmin, memberships, membership, role,
      clinicId: membership?.clinic_id, clinic, staffList,
      doctors: staffList.filter((s) => s.active && (s.role === 'doctor' || s.role === 'owner')),
      me: staffList.find((s) => s.id === membership?.staff_id),
      isOwner: role === 'owner', isDoctor: role === 'doctor' || role === 'owner', isReception: role === 'reception',
      canMoney: role === 'owner' || role === 'reception',
      lang, setLang: setLangState, t,
      name: (o, field = 'name') => (lang === 'ar' && o?.[field + '_ar']) || o?.[field] || '',
      pickClinic: (id) => { localStorage.setItem(CLINIC_KEY, id); setClinicId(id) },
      reloadClinic: loadClinic, reloadAccess: loadAccess,
      notify: (text, type = 'ok') => setToast({ text, type }),
      fail: (e) => setToast({ type: 'error', text: e?.message || String(e) }),
      toast, clearToast: () => setToast(null),
      signOut: async () => { await supabase.auth.signOut(); localStorage.removeItem(CLINIC_KEY); setClinicId(null) },
    }
  }, [session, ready, isAdmin, memberships, membership, clinic, staffList, lang, toast, loadClinic, loadAccess])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Small data hook: const [data, reload, loading] = useLoad(fn, deps)
export function useLoad(fn, deps = []) {
  const { fail } = useApp()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.resolve(fn()).then((d) => alive && setData(d)).catch((e) => alive && fail(e)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [...deps, n])
  return [data, () => setN((x) => x + 1), loading]
}
