import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In development the web app calls the local API through this proxy (same origin), including the
    // live connection (WebSocket, Day 18).
    proxy: { '/api': { target: 'http://localhost:3000', ws: true } },
  },
});
