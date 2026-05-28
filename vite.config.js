import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    host: true, // Exposes the server on local IP
    port: 5173,
    https: true // Enables secure context (HTTPS) required for WebXR
  }
});
