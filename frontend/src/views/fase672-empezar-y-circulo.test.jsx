// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout, { _resetHintQuiet } from './Workout.jsx'
import RoutineEdit from './RoutineEdit.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { setAezioBuild } from '../lib/build-caps.js'

// Fase672: «Empezar este entreno» en la rutina y el aviso de cómo se marca una serie.
vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(), appBase: () => '/' }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const clone = v => JSON.parse(JSON.stringify(v))
let root, container
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const show = (path = '/workout') => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  act(() => root.render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/workout" element={<Workout />} /><Route path="/plan/r/:id" element={<RoutineEdit />} />
  </Routes></MemoryRouter>))
}
const entry = (sets, id = '0025') => ({ id, target: { sets: sets.length, reps: 8 }, sets: sets.map(d => ({ w: 20, r: 8, done: d })) })
const active = (entries, extra = {}) => ({ id: 'a', d: '2026-12-30', start: Date.now(), routineIds: ['r1'], name: 'T', bw: null, cur: 0, entries, ...extra })
const state = patch => {
  const S = { ...clone(DEF), weighIn: false, routines: [{ id: 'r1', name: 'Uno', ex: [{ id: '0025', sets: 3, reps: 8, weight: 20 }] }, { id: 'r2', name: 'Dos', ex: [{ id: '0043', sets: 2, reps: 5, weight: 30 }] }], ...patch }
  useStore.setState({ S, user: null })
}
const hint = () => container.querySelector('.tickhint')
const S = () => useStore.getState().S

beforeEach(() => { vi.useFakeTimers(); _resetHintQuiet(); localStorage.clear(); setAezioBuild(true); useUI.setState({ sheets: [], timer: null, work: null, swipeHint: null }) })
afterEach(() => { if (root) act(() => root.unmount()); container?.remove(); root = null; useUI.getState().stopRest(); setAezioBuild(false); vi.clearAllTimers(); vi.useRealTimers() })

describe('aviso del círculo', () => {
  it('sale en el primer entreno, uno solo, y se va al marcar la primera serie', () => {
    state({ active: active([entry([false, false]), entry([false], '0043')]) }); show()
    expect(container.querySelectorAll('.tickhint')).toHaveLength(1)
    act(() => vi.advanceTimersByTime(60000))
    expect(hint()).not.toBeNull()
    expect(container.querySelector('.swhint:not(.tickhint)')).toBeNull()
    click(container.querySelector('[data-tour="tick"]'))
    expect(S().active.entries[0].sets[0].done).toBe(true)
    expect(hint()).toBeNull()
  })
  it('cerrarlo no marca nada y no vuelve', () => {
    state({ active: active([entry([false])]) }); show()
    click(hint().querySelector('button'))
    expect(hint()).toBeNull()
    expect(S().hints.tickSets).toBe(true)
    expect(S().active.entries[0].sets[0].done).toBe(false)
  })
  it('nombra el RIR solo cuando su columna está a la vista', () => {
    state({ effort: 'rir', active: active([entry([false])]) }); show()
    expect(!!container.querySelector('.effcell')).toBe(true)
    expect(hint().textContent).toContain('RIR')
    act(() => root.unmount()); container.remove()
    state({ effort: 'none', active: active([entry([false])]) }); show()
    expect(hint().textContent).toBe('Set done? Tap the circle to tick it.')
  })
  it('no sale a quien ya ha entrenado, ni al editar o apuntar un entreno pasado, ni fuera de AezioGym', () => {
    for (const [patch, build] of [
      [{ workouts: [{ id: 'w', d: '2026-12-01', entries: [] }], active: active([entry([false])]) }, true],
      [{ active: active([entry([false])], { editingWorkoutId: 'w' }) }, true],
      [{ active: active([entry([false])], { backfill: true }) }, true],
      [{ active: active([entry([false])]) }, false],
    ]) {
      setAezioBuild(build); state(patch); show(); expect(hint()).toBeNull(); act(() => root.unmount()); container.remove()
    }
    root = null
  })
})

describe('empezar desde la rutina', () => {
  const btn = () => container.querySelector('[data-routine-start]')
  it('empieza la rutina que se mira, no la de hoy', () => {
    state({ week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['r1']])), active: null }); show('/plan/r/r2')
    click(btn())
    expect(S().active.routineIds).toEqual(['r2'])
  })
  it('con uno en marcha vuelve a él sin perderlo', () => {
    state({ active: active([entry([true, false])]) }); show('/plan/r/r2')
    expect(btn().textContent).toBe('Back to the workout')
    click(btn())
    expect(S().active.id).toBe('a')
    expect(S().active.entries[0].sets[0].done).toBe(true)
  })
  it('sin ejercicios no hay botón', () => {
    state({ routines: [{ id: 'r2', name: 'Dos', ex: [] }], active: null }); show('/plan/r/r2')
    expect(btn()).toBeNull()
  })
})
