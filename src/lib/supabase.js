import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Throws a readable error, returns data
export async function q(promise) {
  const { data, error } = await promise
  if (error) throw new Error(friendlyError(error))
  return data
}

export function friendlyError(error) {
  const m = error?.message || String(error)
  if (m.includes('no_double_booking')) return 'This doctor already has a booking at that time.'
  if (m.includes('row-level security')) return 'You are not allowed to do this.'
  if (m.includes('Invalid login credentials')) return 'Wrong email or password.'
  if (m.includes('duplicate key') && m.includes('staff_clinic_id_user_id')) return 'This login is already linked to a staff member here.'
  return m
}

// Create a login for a staff member without signing the current user out.
// If the email already has a login (e.g. the doctor works at another clinic), link that one.
export async function createLogin(email, password, clinicId) {
  const temp = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'ark-temp' },
  })
  const { data, error } = await temp.auth.signUp({ email, password })
  if (!error && data?.user?.id && (data.user.identities?.length ?? 1) > 0) return data.user.id
  if (error && !/already|registered|exists/i.test(error.message)) throw new Error(friendlyError(error))
  const id = await q(supabase.rpc('find_user_id', { p_email: email, c: clinicId }))
  if (!id) throw new Error('Could not create or find this login.')
  return id
}
