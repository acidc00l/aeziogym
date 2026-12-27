import { describe, it, expect } from 'vitest'
import { parseCoachPlan, applyCoachPlan } from './coach-import.js'
import { EXIDX } from './exercises.js'
import { muscleWeightsOf, loadOfWorkouts } from './muscles.js'
import { setsDone, setUnitsTotal } from './history.js'

// Fase 661: el crunch normal (0600) y su variante para oblicuos (90002), unidos en superserie y con la variante por lado.
const NORMAL = '0600', OBLIQUE = '90002'
const plan = { opengym_plan: 1, plan_id: 91, name: 'Plan', week: {}, customEx: [], skipped: [], routines: [{ id: 'aezio-91-1', name: 'Día 2', ex: [
  { id: NORMAL, sets: 3, reps: 10, weight: 12.5, tempo: '3-1-1-0', ss: true },
  { id: OBLIQUE, sets: 3, reps: 20, weight: 12.5, tempo: '3-1-1-0', side: true }, // 20 = total de los dos lados: 10 por lado
] }] }

describe('crunch para oblicuos en máquina (90002)', () => {
  it('trabaja los oblicuos y no el recto abdominal', () => {
    const w = muscleWeightsOf(EXIDX[OBLIQUE])
    expect(w.obliques).toBe(1)
    expect(Object.keys(w).filter(k => /^(abs|rectus)/.test(k))).toEqual([])
    expect(muscleWeightsOf(EXIDX[NORMAL]).obliques || 0).toBeLessThan(1)
  })
  it('llega del plan en superserie con el normal, y solo él por lado', () => {
    const parsed = parseCoachPlan(plan, 'kg')
    expect(parsed.skipped || []).toEqual([])
    const s = { routines: [], week: {}, dayPlan: {}, workouts: [], unit: 'kg' }
    applyCoachPlan(s, parsed)
    const [a, b] = s.routines[0].ex
    expect(a.sg).toBeTruthy()
    expect(b.sg).toBe(a.sg)
    expect(a.side).toBeUndefined()
    expect(b).toMatchObject({ id: OBLIQUE, sets: 3, reps: 20, weight: 12.5, side: true })
  })
  it('3 rondas: 9 series marcadas, y 3 de volumen para los oblicuos', () => {
    const done = { w: 12.5, r: 10, done: true }
    const entries = [
      { id: NORMAL, sets: [1, 2, 3].map(() => ({ ...done })) },
      { id: OBLIQUE, sets: [1, 2, 3].map(() => ({ sides: { L: { ...done }, R: { ...done } }, done: true })) },
    ]
    expect(setUnitsTotal(entries)).toBe(9)
    expect(setsDone({ entries })).toBe(9)
    expect(loadOfWorkouts([{ entries: [entries[1]] }]).obliques).toBe(3)
  })
})
