// Supabase project. The anon key is public by design: the database security rules protect the data.
// Never put the service_role key or the database password here.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://YOUR-PROJECT.supabase.co'
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'YOUR-ANON-KEY'
export const CONFIGURED = !SUPABASE_URL.includes('YOUR-PROJECT')
