// @vitest-environment happy-dom
// The read-only Progress screen (src/coach-progress.jsx) as the trainer's panel runs it: the real
// entry, with the same module substitutions the build makes (scripts/coach-progress-plugin.mjs).
//  - it never touches storage, cookies, the network or the beacon, at load, on every part, every
//    segment, every picker and every fold;
//  - it shows what the client sees: Spanish, the four parts, the client's figures, all modules on
//    (also the ones the client switched off), what the client kept out of progression left out;
//  - it offers nothing that edits or leaves the screen;
//  - it tells the panel its height.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SUBSTITUTES } from '../../scripts/coach-progress-plugin.mjs'
import { fixtureState, modulesOff, NOW } from './coach-fixture.test-util.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// Each test loads the whole screen again (and its language pack); with the whole suite running in parallel that takes a while.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 })
const SRC = process.cwd() + '/src/'

const touched = []
const note = what => touched.push(what)
const restore = []
const patch = (obj, key, desc) => {
  const old = Object.getOwnPropertyDescriptor(obj, key)
  Object.defineProperty(obj, key, { configurable: true, ...desc })
  restore.push(() => (old ? Object.defineProperty(obj, key, old) : delete obj[key]))
}

async function mount(state, { theme = 'light', lang = 'es' } = {}) {
  document.body.innerHTML = '<div id="root"></div><script type="application/json" id="aezio-progress-data"></script>'
  document.getElementById('aezio-progress-data').textContent = JSON.stringify({ state, theme, lang })
  vi.resetModules()   // the entry reads the page once, when it loads
  await act(async () => { await import('../coach-progress.jsx') })
  const root = document.getElementById('root')
  // The Spanish pack loads first; wait for the screen (or for the sentence that replaces it).
  for (let i = 0; i < 200 && !root.firstChild; i++) await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  return root
}

const settle = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)) })
const click = async el => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) }); await settle(10) }
const tabs = host => [...host.querySelectorAll('.stats-index-seg button')]
const tabNames = host => tabs(host).map(b => b.textContent)

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.resetModules()
  window.happyDOM?.setURL?.('https://dev.aezio.test/contempt/entrenos/1')
  // Every way into the browser's storage, the network and the beacon, counted.
  for (const k of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) vi.spyOn(Storage.prototype, k).mockImplementation(() => { note('Storage.' + k); return null })
  for (const k of ['localStorage', 'sessionStorage']) patch(globalThis, k, { get() { note(k); return { getItem: () => null, setItem() {}, removeItem() {} } } })
  patch(document, 'cookie', { get() { note('cookie leído'); return '' }, set() { note('cookie escrito') } })
  patch(globalThis, 'fetch', { value: () => { note('fetch'); return Promise.reject(new Error('sin red')) }, writable: true })
  patch(globalThis, 'XMLHttpRequest', { value: function () { note('XMLHttpRequest') }, writable: true })
  patch(globalThis, 'WebSocket', { value: function () { note('WebSocket') }, writable: true })
  patch(globalThis, 'indexedDB', { get() { note('indexedDB'); return undefined } })
  patch(navigator, 'sendBeacon', { value: () => { note('sendBeacon'); return false }, writable: true })
  // The panel's side of the height message.
  patch(window, 'postMessage', { value: vi.fn(), writable: true })
  globalThis.__AEZIO_READONLY__ = true
  // The same swaps the build makes.
  for (const [from, to] of Object.entries(SUBSTITUTES)) vi.doMock(SRC + from, () => import(/* @vite-ignore */ SRC + to))
})
afterAll(() => {
  restore.reverse().forEach(fn => fn())
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.doUnmock('../store/useStore.js')
  delete globalThis.__AEZIO_READONLY__
})
afterEach(() => { document.body.innerHTML = '' })

describe('Progress, read-only', () => {
  let host
  it('the watchers see what they are there to see (so an empty list below means something)', async () => {
    localStorage.getItem('x'); sessionStorage.getItem('x'); void document.cookie; document.cookie = 'a=b'
    void indexedDB; navigator.sendBeacon('/x'); new XMLHttpRequest(); await fetch('/x').catch(() => {})
    expect(touched.splice(0).length).toBeGreaterThanOrEqual(8)
  })
  it('shows the client in Spanish, with the four parts, in the theme the page asks for', async () => {
    host = await mount(fixtureState(), { theme: 'dark' })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(tabNames(host)).toEqual(['Resumen', 'Cuerpo', 'Levantamientos', 'Esfuerzo'])
    expect(host.querySelector('.kpis').textContent).toContain('Entrenos')
    // 24 sessions logged; the one the client kept out of progression is not counted
    expect(host.querySelector('.kpis .tile .v').textContent).toBe('24')
  })

  it('has no way to edit or leave: no header buttons, links, goal or log buttons, ranges, ad or photos', async () => {
    host = await mount(fixtureState())
    expect(host.querySelector('.hdr')).toBeNull()
    expect(host.querySelector('.stats-links')).toBeNull()
    expect(host.querySelector('.bw-head button')).toBeNull()
    expect(host.querySelector('.cardio-week button')).toBeNull()
    expect(host.querySelector('[data-streak-card] .streak-how')).toBeNull()
    expect(host.querySelector('.recent button, .stats-list-h button')).toBeNull()
    // the heatmap's days and the recent workouts open nothing
    expect(host.querySelectorAll('.list .item .chev').length).toBe(0)
    for (const part of tabs(host)) {
      await click(part)
      expect(host.querySelector('.mus-key button')).toBeNull()                       // Ranges
      expect(host.querySelector('[data-strength-levels] button.slevel-about')).toBeNull()
      expect(host.querySelector('.mfind, .partner-ad, [data-day-photos]')).toBeNull()
      expect(host.querySelector('.level-bar')?.tagName ?? 'DIV').toBe('DIV')
      expect(host.querySelector('.bw-rate')?.tagName ?? 'DIV').toBe('DIV')
    }
  })

  it('shows the parts the client switched off in Modules', async () => {
    host = await mount(fixtureState({ modules: modulesOff() }))
    expect(tabNames(host)).toEqual(['Resumen', 'Cuerpo', 'Levantamientos', 'Esfuerzo'])
    expect(host.querySelector('[data-streak-card]')).not.toBeNull()          // Motivation
    await click(tabs(host)[1])
    expect(host.querySelector('#stats-body')).not.toBeNull()                  // Body
    await click(tabs(host)[2])
    expect(host.querySelector('[data-strength-levels]')).not.toBeNull()      // Strength levels
    await click(tabs(host)[3])
    expect(host.querySelector('.effort-card')).not.toBeNull()                 // Effort
  })

  it('touches no storage, cookie, network or beacon while every part, segment, fold and picker is used', async () => {
    host = await mount(fixtureState())
    const pressed = {}
    let sheets = 0
    const pressAll = async (selector, scope = host) => {
      for (const b of [...scope.querySelectorAll(selector)]) { if (document.contains(b) && !b.disabled) { await click(b); pressed[selector] = (pressed[selector] || 0) + 1 } }
    }
    for (const part of tabs(host)) {
      await click(part)
      await settle(200)   // the body map's geometry loads on demand
      // the pickers (exercise, chart, period) open a sheet: choose an option in each
      const OPENERS = '.ex-pick button, .menu-btn, button[aria-haspopup]'
      for (let i = 0, n = host.querySelectorAll(OPENERS).length; i < n; i++) {
        const opener = host.querySelectorAll(OPENERS)[i]   // looked up again: choosing an exercise redraws the rows
        if (!opener) continue
        await click(opener)
        const opt = document.querySelector('#modal-root .sheet .sect-b button, #modal-root .sheet .lrow')
        if (opt) { sheets++; await click(opt) }
        const left = document.querySelector('#modal-root .mback')
        if (left) await click(left)
      }
      await pressAll('.stats-sect .seg button')
      await pressAll('button[aria-expanded]')
      await pressAll('.rec-eta')
      await pressAll('.bm-v .bm-m')
      await pressAll('.mchip')
    }
    // the controls were really used: segments, folds and pickers
    for (const kind of ['.stats-sect .seg button', 'button[aria-expanded]', '.bm-v .bm-m']) expect(pressed[kind], kind).toBeGreaterThan(0)
    expect(sheets).toBeGreaterThanOrEqual(2)
    expect(touched).toEqual([])
  })

  it('tells the panel its height, in the contract\'s message, to its own origin', async () => {
    host = await mount(fixtureState())
    const calls = window.postMessage.mock.calls.filter(c => c[0]?.type === 'aezio-progreso-height')
    expect(calls.length).toBeGreaterThan(0)
    expect(Number.isInteger(calls.at(-1)[0].h)).toBe(true)
    expect(calls.at(-1)[1]).toBe(location.origin)
  })

  it('stays quiet and readable with an empty profile', async () => {
    host = await mount({})
    expect(tabNames(host).slice(0, 3)).toEqual(['Resumen', 'Cuerpo', 'Levantamientos'])
    expect(touched).toEqual([])
  })

  it('says so, in Spanish, when the page carries no usable data', async () => {
    document.body.innerHTML = '<div id="root"></div><script type="application/json" id="aezio-progress-data">{no</script>'
    vi.resetModules()
    await act(async () => { await import('../coach-progress.jsx'); await new Promise(r => setTimeout(r, 100)) })
    expect(document.getElementById('root').textContent).toContain('No se han podido leer los datos')
  })
})
