import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Toon-Fighting Vue 前端构建：webapp/src → 仓库根 dist/
//   - base './'：构建产物用相对路径引用，APK file:// 与 serve.cjs 两种宿主都能走
//   - 引擎资产（ikemen.wasm / ikemen-fs / assets/ui）不走打包，仍在仓库根由 serve.cjs / vfs.js 直出
export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [vue()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 4096,
  },
  server: {
    // dev 时 vite 自己起端口，BFF/引擎走 serve.cjs（默认 8105）
    proxy: {
      '/api': 'http://127.0.0.1:8105',
    },
  },
});
