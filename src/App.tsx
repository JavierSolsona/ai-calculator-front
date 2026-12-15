import { Navigate, Outlet, Route, Routes } from 'react-router'
import { ThemeProvider } from '@mui/material/styles'
import AppLayout from './components/AppLayout'
import GuestOnly from './components/GuestOnly'
import NotificationProvider from './components/NotificationProvider'
import CalculatorPage from './pages/CalculatorPage'
import HistoryPage from './pages/HistoryPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import { theme } from './theme'
import './App.css'

/** Centered frame of the guest pages: the app heading above the card. */
function GuestShell() {
  return (
    <main className="app">
      <h1>AI Calculator</h1>
      <Outlet />
    </main>
  )
}

/**
 * Routes. Guest pages (/login, /register) redirect a logged-in user to /calculator; the
 * logged-in pages share AppLayout (side panel + session check). The router is provided by
 * main.tsx.
 */
export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <NotificationProvider>
        <Routes>
          <Route element={<GuestShell />}>
            <Route element={<GuestOnly />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
            </Route>
          </Route>
          <Route element={<AppLayout />}>
            <Route path="/calculator" element={<CalculatorPage />} />
            <Route path="/history" element={<HistoryPage />} />
          </Route>
          {/* Old links from before the calculator existed. */}
          <Route path="/home" element={<Navigate to="/calculator" replace />} />
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </NotificationProvider>
    </ThemeProvider>
  )
}
