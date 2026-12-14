import { Navigate, Route, Routes } from 'react-router'
import { ThemeProvider } from '@mui/material/styles'
import HealthStatus from './components/HealthStatus'
import NotificationProvider from './components/NotificationProvider'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import { theme } from './theme'
import './App.css'

/** App shell (heading + backend status) on every page; the router is provided by main.tsx. */
export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <NotificationProvider>
        <main className="app">
          <h1>AI Calculator</h1>
          <HealthStatus />
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </main>
      </NotificationProvider>
    </ThemeProvider>
  )
}
