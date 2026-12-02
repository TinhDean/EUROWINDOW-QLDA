import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
    // Trang hướng dẫn đọc thẳng các file .md ở thư mục gốc repo (một nguồn nội dung duy nhất)
    fs: { allow: ['..'] },
  },
});
