// Vite plugins of the read-only Progress build (vite.coach.config.js, src/coach-progress.jsx).
//
// 1. coachSubstitutes: in that build, a handful of the app's modules are swapped for small
//    stand-ins that touch no storage and no network (the store, the interface store, the editing
//    sheets, the seasonal decoration...). The swap is by file, wherever it is imported from, so
//    Stats.jsx and every component under it are the app's own, untouched.
// 2. coachLanguagePacks: the language packs are loaded on demand with import.meta.glob over every
//    language; the trainer's view is in Spanish only, so the glob is narrowed (and the exercise
//    steps and descriptions, which Progress never shows, are left out) instead of shipping 25 packs.
// 3. coachManifest: writes manifest.json beside the build for the web page that embeds it, and (fase390)
//    muscle-weights.json, the app's muscle model as data, named in the manifest as `muscle_weights`.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildMuscleWeights } from './coach-muscle-weights.mjs'

/** File (relative to src/) that is replaced -> the file that replaces it. */
export const SUBSTITUTES = {
  'store/useStore.js': 'store/useStore.readonly.js',
  'store/useUI.js': 'store/useUI.readonly.js',
  'sheets.jsx': 'coach-view/sheets.readonly.jsx',
  'components/PartnerAd.jsx': 'coach-view/nothing.jsx',
  'components/Seasonal.jsx': 'coach-view/nothing.jsx',
  'components/DailyFormCard.jsx': 'coach-view/nothing.jsx',
  'components/ReportSheet.jsx': 'coach-view/report-sheet.readonly.js',
  'lib/wrapped-ui.js': 'coach-view/wrapped-ui.readonly.js',
}

export function coachSubstitutes(srcDir) {
  return {
    name: 'coach-progress-substitutes',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null
      const file = resolve(dirname(importer.split('?')[0]), source)
      const to = SUBSTITUTES[relative(srcDir, file).split('\\').join('/')]
      return to ? resolve(srcDir, to) : null
    },
  }
}

const GLOBS = [
  ["import.meta.glob('../locales/*.js')", "import.meta.glob('../locales/es.js')"],
  ["import.meta.glob('../exercise-names/*.js')", "import.meta.glob('../exercise-names/es.js')"],
  ["import.meta.glob('../instr/*.js')", '{}'],
  ["import.meta.glob('../exercise-desc/*.js')", '{}'],
]

export function coachLanguagePacks() {
  return {
    name: 'coach-progress-language-packs',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]src[\\/]lib[\\/]i18n\.js$/.test(id.split('?')[0])) return null
      let out = code
      for (const [from, to] of GLOBS) {
        // If i18n.js changes shape, fail the build loudly instead of shipping every language.
        if (!out.includes(from)) throw new Error('coach-progress: i18n.js ya no contiene ' + from)
        out = out.replace(from, to)
      }
      return { code: out, map: null }
    },
  }
}

// `S.name`, `st.name` and `XS.name` in the code that was bundled: the top-level keys of the profile the
// view reads (a static estimate: it takes in what the code of the bundle names, not what a given profile holds).
const KEY_RE = /\b(?:S|st|XS)\??\.([A-Za-z_]\w*)/g

export function coachManifest({ srcDir, outDir, version }) {
  return {
    name: 'coach-progress-manifest',
    apply: 'build',
    // After the bundle is written: the CSS asset only exists in the bundle from this point on.
    async writeBundle(options, bundle) {
      const chunks = Object.values(bundle)
      const entry = chunks.find(c => c.type === 'chunk' && c.isEntry)
      if (!entry) throw new Error('coach-progress: no hay chunk de entrada')
      const css = chunks.filter(c => c.type === 'asset' && c.fileName.endsWith('.css')).map(c => c.fileName).sort()
      const keys = new Set()
      for (const c of chunks) {
        if (c.type !== 'chunk') continue
        for (const [id, info] of Object.entries(c.modules || {})) {
          if (!info.renderedLength) continue   // tree-shaken away entirely
          const file = id.split('?')[0]
          if (!/\.(js|jsx)$/.test(file) || file.includes('node_modules') || !file.startsWith(srcDir) || !existsSync(file)) continue
          for (const m of readFileSync(file, 'utf8').matchAll(KEY_RE)) keys.add(m[1])
        }
      }
      let commit = ''
      try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: srcDir, encoding: 'utf8' }).trim() } catch { commit = 'desconocido' }
      const manifest = {
        commit,
        version,
        built_at: new Date().toISOString(),
        entry_js: entry.fileName,
        css,
        keys_used: [...keys].sort(),
      }
      // The muscle model for the trainer's coverage card. If it cannot be produced the view still builds
      // (Progress keeps updating) and the manifest simply does not name the file: the card then says "not available".
      try {
        const weights = await buildMuscleWeights({ version, commit })
        writeFileSync(resolve(options.dir || outDir, 'muscle-weights.json'), JSON.stringify(weights) + '\n')
        manifest.muscle_weights = 'muscle-weights.json'
      } catch (err) {
        console.warn('coach-progress: no se pudo generar muscle-weights.json: ' + (err && err.message ? err.message : err))
      }
      writeFileSync(resolve(options.dir || outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    },
  }
}
