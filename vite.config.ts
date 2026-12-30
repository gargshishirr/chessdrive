import { defineConfig } from 'vite';

const address = { port: 4640, strictPort: true };

export default defineConfig({
  server: address,
  preview: address,
});
