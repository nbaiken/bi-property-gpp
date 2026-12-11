import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    // временная публичная ссылка через Cloudflare Tunnel (README → «Временная ссылка»)
    allowedHosts: [".trycloudflare.com"],
    // Docker Desktop на Windows не пробрасывает события файлов в контейнер
    watch: { usePolling: true, interval: 500 },
    // Proxy API calls to the Django backend (service name "backend" in compose).
    proxy: {
      "/api": {
        target: process.env.VITE_PROXY_TARGET ?? "http://backend:8000",
        changeOrigin: true,
      },
    },
  },
});
