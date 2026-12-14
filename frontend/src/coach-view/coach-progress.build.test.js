// The read-only Progress build, built for real (vite.coach.config.js): what comes out, what it
// carries and what it must not. Builds into a temporary folder; the app's own build is not touched.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'vite'

const FRONTEND = process.cwd()
let dir
let manifest
const files = []
const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p) } }

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'coach-progress-'))
  process.env.COACH_OUT = dir
  await build({ configFile: resolve(FRONTEND, 'vite.coach.config.js'), logLevel: 'silent' })
  walk(dir)
  manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
}, 120000)
afterAll(() => { delete process.env.COACH_OUT; if (dir) rmSync(dir, { recursive: true, force: true }) })

const code = () => files.filter(f => /\.(js|css)$/.test(f)).map(f => [f, readFileSync(f, 'utf8')])

describe('read-only Progress build', () => {
  it('writes the manifest the web page reads', () => {
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$|^desconocido$/)
    expect(manifest.version).toBe(JSON.parse(readFileSync(join(FRONTEND, 'package.json'), 'utf8')).version)
    expect(new Date(manifest.built_at).toISOString()).toBe(manifest.built_at)
    expect(existsSync(join(dir, manifest.entry_js))).toBe(true)
    expect(manifest.css.length).toBeGreaterThan(0)
    for (const c of manifest.css) expect(existsSync(join(dir, c))).toBe(true)
    expect(Array.isArray(manifest.keys_used)).toBe(true)
    for (const k of ['workouts', 'bodyweight', 'routines', 'unit', 'modules', 'week', 'customEx', 'weekStart']) expect(manifest.keys_used).toContain(k)
  })
  it('is served from /assets/aeziogym-progreso/ and has no html page of its own', () => {
    expect(readFileSync(join(dir, manifest.entry_js), 'utf8')).toContain('/assets/aeziogym-progreso/')
    expect(files.some(f => f.endsWith('.html'))).toBe(false)
  })
  it('carries no storage key, no storage, no cookie, no network call and no server address', () => {
    const banned = [
      /gym_state_v1/, /gym_sync|gym_owner|gym_user|gym_dirty/, /localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/,
      /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /serviceWorker/, /\bfetch\(/, /\bfetch\s*:/,
      /["'`]\/api[/"'`]/, /["'`]https?:\/\/[^"'`]*\/api/, /aezio_visible_ex/,
    ]
    for (const [f, src] of code()) for (const re of banned) expect(re.test(src), `${f.replace(dir, '')} contiene ${re}`).toBe(false)
  })
  it('ships Spanish only, not the 25 language packs', () => {
    const chunks = files.filter(f => /chunks\//.test(f))
    expect(chunks.length).toBeLessThanOrEqual(6)
  })
  it('stays small enough to serve (the size is reported, not bounded tightly)', () => {
    const total = files.reduce((n, f) => n + statSync(f).size, 0)
    const gz = files.filter(f => /\.(js|css)$/.test(f)).reduce((n, f) => n + gzipSync(readFileSync(f)).length, 0)
    expect(total).toBeLessThan(4 * 1024 * 1024)
    expect(gz).toBeLessThan(1024 * 1024)
  })
})
