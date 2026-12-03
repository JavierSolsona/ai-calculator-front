import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Port 5173 is in the backend's default CORS_ALLOWED_ORIGINS.
// Bind IPv4 loopback explicitly: Node resolves "localhost" to ::1 only, which left
// http://127.0.0.1:5173 unreachable. Browsers and curl fall back from ::1 to 127.0.0.1,
// so http://localhost:5173 keeps working. Loopback only; not exposed on the LAN.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
})
