// The read-only Progress screen for the trainer's panel (Aezio, aezio.website/contempt/entrenos/{id}).
// A build apart from the app's (vite.config.js is untouched): the same views/Stats.jsx and lib/, with
// the store, the interface store and the editing sheets replaced by read-only stand-ins
// (scripts/coach-progress-plugin.mjs) and no network, storage or cookies.
//
//   npm run build:coach-progress            -> ../../aezio-plan/fase388/progreso-build (or COACH_OUT=dir)
//
// Output: the entry script, its CSS and chunks, and manifest.json (commit, version, entry_js, css,
// keys_used). The page that embeds it brings #root and the profile JSON; see src/coach-progress.jsx.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { coachSubstitutes, coachLanguagePacks, coachManifest } from './scripts/coach-progress-plugin.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const srcDir = resolve(here, 'src')
const version = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8')).version
const outDir = resolve(process.env.COACH_OUT || '/home/r0ot/Claude_folder/aezio-plan/fase388/progreso-build')

export default defineConfig({
  base: '/assets/aeziogym-progreso/',
  define: {
    __AEZIO_READONLY__: 'true',
    __APP_VERSION__: JSON.stringify(version),
    __SEASON_CLOCK__: 'false',
  },
  plugins: [
    coachSubstitutes(srcDir),
    coachLanguagePacks(),
    react(),
    coachManifest({ srcDir, outDir, version }),
  ],
  publicDir: false,
  build: {
    outDir,
    emptyOutDir: true,
    manifest: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2000,
    target: ['safari15', 'chrome100', 'firefox100', 'edge100'],
    rollupOptions: {
      input: resolve(srcDir, 'coach-progress.jsx'),
      output: {
        entryFileNames: 'progreso-[hash].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
})
