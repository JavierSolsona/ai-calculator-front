/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Port 5173 is in the backend's default CORS_ALLOWED_ORIGINS.
// Bind IPv4 loopback explicitly: Node resolves "localhost" to ::1 only, which left
// http://127.0.0.1:5173 unreachable. Browsers and curl fall back from ::1 to 127.0.0.1,
// so http://localhost:5173 keeps working. Loopback only; not exposed on the LAN.
export default defineConfig(({ command, mode }) => {
  // Fail the production build instead of shipping a bundle that calls each visitor's localhost.
  if (command === 'build' && mode === 'production') {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    if (!env.VITE_API_BASE_URL?.trim()) {
      throw new Error(
        'VITE_API_BASE_URL must be set for production builds (e.g. VITE_API_BASE_URL=https://api.example.com pnpm build).',
      )
    }
  }

  return {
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
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx', 'src/vite-env.d.ts'],
        reporter: ['text', 'html'],
        // Approved minimum. Add tests rather than lowering these.
        thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
      },
    },
  }
})
