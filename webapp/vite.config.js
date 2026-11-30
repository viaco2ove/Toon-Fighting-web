import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import pkg from './package.json';
import fs from 'node:fs';
import path from 'node:path';

// Toon-Fighting Vue 前端构建：webapp/src → 仓库根 dist/
//   - base './'：构建产物用相对路径引用，APK file:// 与 serve.cjs 两种宿主都能走
//   - 引擎资产（ikemen.wasm / ikemen-fs / assets/ui）不走打包，仍在仓库根由 serve.cjs / vfs.js 直出
export default defineConfig(({ mode }) => {
  // 版本号（对齐 Toonflow-game-web 口径）：VITE_APP_VERSION 优先取 .env，缺省用 package.json
  // vite 的 env 目录=webapp/（root），仓库根 .env 用 envDir 指过去
  const env = loadEnv(mode, path.join(__dirname, '..'), 'VITE_APP_VERSION');
  let appVersion = env.VITE_APP_VERSION || pkg.version;
  // .env 里 VITE_APP_VERSION 被注释/留空时 loadEnv 给空串 → 落回包版本
  if (!appVersion) appVersion = pkg.version;
  return {
    root: __dirname,
    base: './',
    envDir: path.join(__dirname, '..'),
    plugins: [vue()],
    define: {
      // 设置面板版本行（SettingsScreen 账号与服务器 pane）
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
    },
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
  };
});
