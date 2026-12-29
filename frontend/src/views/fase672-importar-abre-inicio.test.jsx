// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import CoachImport from './CoachImport.jsx'
import { DEF, useStore } from '../store/useStore.js'

// Fase672: tras «Añadir a mi app» se abre Inicio, donde está el «Empezar» de hoy.
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(), appBase: () => '/' }))
vi.mock('../lib/coach-import.js', async orig => ({ ...await orig(),
  parseCoachPlan: () => ({ name: 'P', exerciseCount: 1, dropped: 0, skipped: [], routines: [{ id: 'aezio-1-1', name: 'Uno', ranges: [], ex: [{ id: '0025', sets: 3, reps: 8, weight: 20 }] }] }),
  coachPlanChanges: () => ({ routines: [{ isNew: true }], removed: [] }),
  applyCoachPlan: s => { s.routines = [{ id: 'aezio-1-1', name: 'Uno', ex: [] }] } }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, box
afterEach(() => { act(() => root.unmount()); box.remove(); sessionStorage.clear() })
const open = async () => {
  sessionStorage.setItem('coach_plan_tok', '{}')
  useStore.setState({ S: JSON.parse(JSON.stringify(DEF)), user: null })
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box)
  await act(async () => root.render(<MemoryRouter initialEntries={['/import/tok']}><Routes>
    <Route path="/import/:token" element={<CoachImport />} /><Route path="/home" element={<i>INICIO</i>} /><Route path="/plan" element={<i>PLAN</i>} />
  </Routes></MemoryRouter>))
}
const press = name => act(async () => { [...box.querySelectorAll('button')].find(b => b.textContent === name).click() })
it('al añadir el plan se guarda y se abre Inicio', async () => {
  await open(); await press('Add to my app')
  expect(box.textContent).toBe('INICIO')
  expect(useStore.getState().S.routines.map(r => r.id)).toEqual(['aezio-1-1'])
})
it('Cancelar sigue llevando a Plan y no añade nada', async () => {
  await open(); await press('Cancel')
  expect(box.textContent).toBe('PLAN')
  expect(useStore.getState().S.routines).toEqual([])
})
