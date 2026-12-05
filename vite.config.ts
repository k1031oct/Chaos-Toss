import { defineConfig } from 'vite';

const appEdition = process.env.CHAOS_TOSS_EDITION === 'FULL' ? 'FULL' : 'WEB_TRIAL';

export default defineConfig({
  base: './',
  define: {
    __APP_EDITION__: JSON.stringify(appEdition)
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100000,
    chunkSizeWarningLimit: 1200,
    // Windows 版は単一の bundle.html にインライン化するため、3D ワールドの遅延チャンクも 1 本にまとめる
    rollupOptions: appEdition === 'FULL' ? { output: { inlineDynamicImports: true } } : {}
  },
  server: { port: 5173, strictPort: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' }
} as any);
