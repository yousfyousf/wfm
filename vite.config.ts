import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({mode}) => {
  const rootDir = import.meta.dirname;
  const buildTarget = (process.env.BUILD_TARGET || mode || 'web').toLowerCase();
  const outDir =
    buildTarget === 'electron'
      ? path.resolve(rootDir, 'desktop-electron/dist')
      : path.resolve(rootDir, 'dist');

  return {
    base: './',
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            // recharts/d3 intentionally NOT manual-chunked: every importer is
            // lazy, and a manual vendor chunk gets preloaded with the entry.
            if (id.includes('node_modules/exceljs')) {
              return 'excel-vendor';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons-vendor';
            }
            if (
              id.includes('node_modules/firebase') ||
              id.includes('node_modules/@firebase')
            ) {
              return 'firebase-vendor';
            }
            if (id.includes('node_modules/motion')) {
              return 'motion-vendor';
            }
            if (id.includes('node_modules/@google/genai')) {
              return 'genai-vendor';
            }
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      // NOTE: src/assets is intentionally NOT copied into dist anymore —
      // Vite already bundles `new URL('../assets/...', import.meta.url)`
      // references, and public/assets holds the runtime fallback copy.
      // Copying src/assets shipped the companion avatar a third time.
      {
        // Self-hosted OCR runtime (Tesseract.js): worker + LSTM core are
        // copied next to public/ocr/eng.traineddata.gz so meter-number
        // OCR runs fully on-device, lazy-loaded only when a photo needs
        // it — no CDN, no API key.
        name: 'copy-ocr-assets',
        apply: 'build',
        closeBundle(): void {
          const dest = path.resolve(outDir, 'ocr');
          fs.mkdirSync(dest, {recursive: true});
          const files: Array<[string, string]> = [
            ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
            ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
            ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
          ];
          for (const [src, name] of files) {
            const from = path.resolve(rootDir, src);
            if (fs.existsSync(from)) fs.copyFileSync(from, path.resolve(dest, name));
          }
          // PaddleOCR (PP-OCRv4) via ONNX Runtime Web: wasm runtime
          // copied next to public/ocr-paddle/{det,rec}.onnx models.
          const paddleDest = path.resolve(outDir, 'ocr-paddle');
          fs.mkdirSync(paddleDest, {recursive: true});
          for (const name of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd.wasm']) {
            const from = path.resolve(rootDir, 'node_modules/onnxruntime-web/dist', name);
            if (fs.existsSync(from)) fs.copyFileSync(from, path.resolve(paddleDest, name));
          }
        },
      },
      {
        name: 'sync-electron-dist',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          if (buildTarget === 'electron') {
            const rootDist = path.resolve(rootDir, 'dist');
            if (fs.existsSync(outDir) && outDir !== rootDist) {
              fs.cpSync(outDir, rootDist, {recursive: true, force: true});
            }
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'motion/react'],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
