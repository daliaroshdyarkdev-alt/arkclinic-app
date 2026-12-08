import { Navigate, Route, Routes } from 'react-router-dom'
import { useApp } from './lib/app.jsx'
import { CONFIGURED } from './config.js'
import Layout from './components/Layout.jsx'
import { Spinner, Toast } from './components/ui.jsx'
import Login, { ResetPassword } from './pages/Login.jsx'
import Pick from './pages/Pick.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Schedule from './pages/Schedule.jsx'
import Patients from './pages/Patients.jsx'
import PatientFile from './pages/PatientFile.jsx'
import Consultation from './pages/Consultation.jsx'
import Finance from './pages/Finance.jsx'
import Messages from './pages/Messages.jsx'
import Settings from './pages/Settings.jsx'
import Admin, { AdminClinic } from './pages/Admin.jsx'

export default function App() {
  const { session, ready, memberships, membership, isAdmin, role } = useApp()

  if (!CONFIGURED) return <div className="center-page"><div className="card narrow"><h2>ArkClinic</h2><p>Supabase is not connected yet. Add the project URL and anon key in src/config.js.</p></div></div>
  if (session === undefined || (session && !ready)) return <div className="center-page"><Spinner /><Toast /></div>

  if (!session) {
    return (
      <>
        <Routes>
          <Route path="/reset" element={<ResetPassword />} />
          <Route path="*" element={<Login />} />
        </Routes>
        <Toast />
      </>
    )
  }

  const needsPick = memberships.length > 1 && !membership
  const noClinic = memberships.length === 0

  return (
    <>
      <Routes>
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="/pick" element={<Pick />} />
        {noClinic && !isAdmin && <Route path="*" element={<Pick />} />}
        {needsPick && <Route path="*" element={<Navigate to="/pick" replace />} />}
        <Route element={<Layout />}>
          {noClinic && isAdmin && <Route path="/" element={<Navigate to="/admin" replace />} />}
          {membership && <>
            <Route path="/" element={<Dashboard />} />
            <Route path="/schedule" element={<Schedule />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/patients/:id" element={<PatientFile />} />
            {(role === 'owner' || role === 'doctor') && <Route path="/consult/:id" element={<Consultation />} />}
            {(role === 'owner' || role === 'reception') && <Route path="/finance" element={<Finance />} />}
            {(role === 'owner' || role === 'reception') && <Route path="/messages" element={<Messages />} />}
            {role === 'owner' && <Route path="/settings" element={<Settings />} />}
          </>}
          {isAdmin && <Route path="/admin" element={<Admin />} />}
          {isAdmin && <Route path="/admin/clinic/:id" element={<AdminClinic />} />}
          <Route path="*" element={<Navigate to={membership ? '/' : '/admin'} replace />} />
        </Route>
      </Routes>
      <Toast />
    </>
  )
}
