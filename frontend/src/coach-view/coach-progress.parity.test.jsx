// @vitest-environment happy-dom
// The read-only Progress and the app's own Stats give the same figures for the same profile:
// the same screen and lib/, so the trainer reads exactly what the client reads. Compared piece by
// piece: summary tiles, streak, challenges, cardio, recent workouts, the exercise chart's caption
// and sessions (each exercise, each chart), the muscles card (sets by week, month, quarter and
// all, planned, fatigue, strength) and effort by period. The app's side is Stats.jsx itself with a
// plain stand-in store (as the app's own Stats tests do); the read-only side is the real entry.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { build } from 'vite'
import { SUBSTITUTES } from '../../scripts/coach-progress-plugin.mjs'
import { fixtureState, modulesOff, NOW } from './coach-fixture.test-util.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const SRC = process.cwd() + '/src/'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const settle = (ms = 60) => act(async () => { await sleep(ms) })
const press = async el => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) }); await settle(10) }
// What the read-only screen leaves out on purpose (buttons that edit or open another screen) is left out of the reading.
const EDITORS = '.streak-how, .slevel-about, .effort-off, [data-strength-levels] .row.between button, .mus-key button, .cardio-week .row.between button, .bw-head button'
const text = e => { const c = e.cloneNode(true); c.querySelectorAll(EDITORS).forEach(n => n.remove()); return c.textContent.replace(/\s+/g, ' ').trim() }
const all = (host, sel) => [...host.querySelectorAll(sel)].map(text)

let roots = []
function unmountAll() { for (const r of roots.splice(0)) { try { act(() => r()) } catch { /* gone */ } } document.body.innerHTML = '' }

/** The screen in the app's way (Stats.jsx on a stand-in store) or in the read-only way (the entry). */
async function open(kind, state) {
  vi.resetModules()
  vi.doUnmock(SRC + 'store/useStore.js')
  for (const k of Object.keys(SUBSTITUTES)) vi.doUnmock(SRC + k)
  document.body.innerHTML = ''
  if (kind === 'app') {
    delete globalThis.__AEZIO_READONLY__
    const { normalizeState } = await import('../lib/state-defaults.js')
    const S = normalizeState(state)
    const store = Object.assign(sel => sel({ S, user: null, config: null, tourSandbox: false }), { getState: () => ({ S, user: null, config: null, update() {} }) })
    vi.doMock(SRC + 'store/useStore.js', () => ({ useStore: store }))
    vi.doMock(SRC + 'sheets.jsx', async () => ({ bwSheet() {}, goalSheet() {}, calendarSheet() {}, dayOverrideSheet() {}, workoutDetailSheet() {}, exerciseHistorySheet() {}, weighInsSheet() {}, WorkoutRow: (await import('./sheets.readonly.jsx')).WorkoutRow, bwDeltaColor: () => 'inherit' }))
    const [{ default: Stats }, { setAezioBuild }, { setLang }, { bindUI }, { useUI }, { registerCustom }] = await Promise.all([
      import('../views/Stats.jsx'), import('../lib/build-caps.js'), import('../lib/i18n.js'), import('../components/ui.jsx'), import('../store/useUI.js'), import('../lib/exercises.js'),
    ])
    registerCustom(S.customEx)
    bindUI(useUI)
    setAezioBuild(true)
    await setLang('es', true, false)
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => { root.render(<MemoryRouter><Stats /></MemoryRouter>) })
    roots.push(() => root.unmount())
    await settle(300)
    return { host, part: async () => {}, sheetOptions: opener => appSheet(useUI, opener) }
  }
  globalThis.__AEZIO_READONLY__ = true
  for (const [from, to] of Object.entries(SUBSTITUTES)) vi.doMock(SRC + from, () => import(/* @vite-ignore */ SRC + to))
  document.body.innerHTML = '<div id="root"></div><script type="application/json" id="aezio-progress-data"></script>'
  document.getElementById('aezio-progress-data').textContent = JSON.stringify({ state, theme: 'light', lang: 'es' })
  await act(async () => { await import('../coach-progress.jsx') })
  const host = document.getElementById('root')
  for (let i = 0; i < 200 && !host.firstChild; i++) await settle(50)
  await settle(300)
  return {
    host,
    part: async n => { await press([...host.querySelectorAll('.stats-index-seg button')][n]); await settle(200) },
    sheetOptions: async opener => {
      await press(opener)
      const sheet = document.querySelector('#modal-root .sheet')
      return { options: [...sheet.querySelectorAll('.sect-b button')], close: async () => { await press(document.querySelector('#modal-root .mback')) } }
    },
  }
}

// The app has no sheet host in this test: render the sheet the picker asked for, as the app's own tests do.
async function appSheet(useUI, opener) {
  await press(opener)
  const sheet = useUI.getState().sheets.at(-1)
  const holder = document.createElement('div')
  document.body.appendChild(holder)
  const root = createRoot(holder)
  await act(async () => { root.render(sheet.render(() => {})) })
  return {
    options: [...holder.querySelectorAll('.sect-b button')],
    close: async () => { await act(async () => { root.unmount() }); holder.remove(); useUI.setState({ sheets: [] }) },
  }
}

/** Every figure the screen shows, part by part. `view.part(n)` shows part n in the read-only screen (the app shows all). */
async function figures(view, { readOnly }) {
  const { host } = view
  const out = {}
  let editors = 0   // what edits or leaves the screen, seen on any part
  const show = async n => { if (readOnly) await view.part(n); editors += host.querySelectorAll(EDITORS + ', .hdr, .stats-links, .cardio-week button, .bw-head button, button.bw-rate, button.level-bar').length }
  const pick = async (opener, index) => {
    const sheet = await view.sheetOptions(opener)
    const label = text(sheet.options[index])
    await press(sheet.options[index])
    await sheet.close?.().catch?.(() => {})
    return label
  }
  await show(0)
  out.tiles = all(host, '.kpis .tile')
  out.streak = all(host, '.streak-card')
  out.challenges = all(host, '.challenges-stats .card-fold')
  out.cardio = all(host, '.cardio-week')
  out.recent = all(host, '.stats-list-h + .list .item .ss')
  await show(1)
  out.weightRate = all(host, '.bw-rate')
  out.weightChartHead = all(host, '#stats-body .card h2')
  await show(2)
  // the exercise chart: each exercise (first three), each chart it offers
  const exRows = () => [...host.querySelectorAll('.ex-pick button')]
  const nEx = Math.min(3, (await (async () => { const s = await view.sheetOptions(exRows()[0]); const n = s.options.length; await s.close(); return n })()))
  out.exercises = []
  for (let i = 0; i < nEx; i++) {
    const label = await pick(exRows()[0], i)
    const entry = { label, charts: {} }
    const chartRow = exRows()[1]
    const nCharts = chartRow ? await (async () => { const s = await view.sheetOptions(chartRow); const n = s.options.length; await s.close(); return n })() : 1
    for (let c = 0; c < nCharts; c++) {
      const chartLabel = chartRow ? await pick(exRows()[1], c) : 'top'
      entry.charts[chartLabel] = { caption: all(host, '.ex-cap'), notes: all(host, '.ex-note'), days: all(host, '.ex-day') }
    }
    out.exercises.push(entry)
  }
  // muscles: planned, then completed by week / 30d / 90d / all, then fatigue and strength
  const card = () => host.querySelector('.muscles-card')
  const modeBtns = () => [...card().querySelectorAll('.mus-mode button')]
  await press(modeBtns()[1])
  out.musclesPlanned = all(card(), '[data-muscle-volume]')
  await press(modeBtns()[0])
  out.musclesBy = {}
  for (let i = 0; i < 4; i++) {
    await pick(card().querySelector('.menu-btn'), i)
    out.musclesBy[i] = { rows: all(card(), '[data-muscle-volume]'), cap: all(card(), '.mus-cap, .mus-week') }
  }
  const views = () => [...card().querySelectorAll(':scope > .seg-range button')]
  for (const [i, name] of [[1, 'fatigue'], [2, 'strength']]) {
    await press(views()[i])
    await settle(100)
    out['muscles_' + name] = text(card())
    const chips = [...card().querySelectorAll('.rec-eta')]
    if (chips[0]) { await press(chips[0]); out['muscles_' + name + '_detail'] = text(card()) }
  }
  out.strengthLevels = all(host, '[data-strength-levels]')
  await show(3)
  out.effort = {}
  const bar = [...host.querySelectorAll('.effort-card .seg-range button')]
  for (let i = 0; i < bar.length; i++) { await press(bar[i]); out.effort[i] = text(host.querySelector('.effort-card')) }
  out.timePerExercise = all(host, '[data-exercise-time]')
  Object.defineProperty(out, 'editors', { value: editors, enumerable: false })
  return out
}

/** The profile cut to the keys the build says the view uses (manifest.json keys_used): what the panel will send. */
async function usedKeys() {
  const dir = mkdtempSync(join(tmpdir(), 'coach-keys-'))
  process.env.COACH_OUT = dir
  try {
    await build({ configFile: resolve(process.cwd(), 'vite.coach.config.js'), logLevel: 'silent' })
    return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).keys_used
  } finally { delete process.env.COACH_OUT; rmSync(dir, { recursive: true, force: true }) }
}
const pick = (state, keys) => Object.fromEntries(Object.entries(state).filter(([k]) => keys.includes(k)))

let appFull, roFull, roOff, roCut, keys
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  window.happyDOM?.setURL?.('https://dev.aezio.test/contempt/entrenos/1')
  appFull = await figures(await open('app', fixtureState()), { readOnly: false }); unmountAll()
  roFull = await figures(await open('ro', fixtureState()), { readOnly: true }); unmountAll()
  roOff = await figures(await open('ro', fixtureState({ modules: modulesOff() })), { readOnly: true }); unmountAll()
  keys = await usedKeys()
  roCut = await figures(await open('ro', pick(fixtureState(), keys)), { readOnly: true }); unmountAll()
}, 180000)
afterAll(() => { vi.useRealTimers(); delete globalThis.__AEZIO_READONLY__; vi.restoreAllMocks() })

describe('Progress read-only vs the app\'s Stats, same profile', () => {
  it('reads real figures (the comparison is not between two empty screens)', () => {
    expect(appFull.tiles[0]).toMatch(/24/)             // the workout kept out of progression is not counted
    expect(appFull.musclesBy[3].rows.length).toBeGreaterThan(3)
    expect(appFull.exercises.length).toBe(3)
    expect(appFull.exercises.some(e => Object.keys(e.charts).length > 1)).toBe(true)
    expect(new Set(appFull.exercises.map(e => e.label)).size).toBe(3)
    expect(appFull.muscles_fatigue.length).toBeGreaterThan(20)
    expect(appFull.effort[1]).toMatch(/RIR|RPE/)
    expect(appFull.strengthLevels.length).toBeGreaterThan(0)
    expect(appFull.weightRate.length).toBeGreaterThan(0)
    expect(appFull.cardio.length + appFull.streak.length).toBeGreaterThan(0)
  })
  it('shows the app\'s editing buttons and links in the app, and none of them read-only', () => {
    expect(appFull.editors).toBeGreaterThan(5)
    expect(roFull.editors).toBe(0)
    expect(roOff.editors).toBe(0)
  })
  it('gives the same summary, sets per muscle, fatigue, strength, effort and exercise figures', () => {
    expect(roFull).toEqual(appFull)
  })
  it('gives the same figures from the profile cut to the manifest\'s keys_used (what the panel sends)', () => {
    expect(Object.keys(fixtureState()).filter(k => !keys.includes(k))).toEqual(expect.not.arrayContaining(['workouts']))
    expect(roCut).toEqual(appFull)
  })
  it('gives the same figures when the client had Effort, Body, Motivation and Strength levels switched off', () => {
    expect(roOff).toEqual(appFull)
  })
})
