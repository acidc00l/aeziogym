// fase636: el plan del entrenador pone la figura (diagrama y dibujos) según el sexo del cliente, sin pisar lo que él elija.
import { describe, it, expect } from 'vitest'
import { applyCoachPending } from './coach-import.js'
import { EXDB, figureOf } from './exercises.js'

const lift = EXDB.find(e => e.bp !== 'cardio').id
const send = (s, figure, plan = 36) => applyCoachPending(s, [{ kind: 'plan', bundle: {
  opengym_plan: 1, plan_id: plan, name: 'Plan', week: {}, customEx: [], skipped: [], ...(figure === undefined ? {} : { figure }),
  routines: [{ id: `aezio-${plan}-0`, name: 'Día 1', ex: [{ id: lift, sets: 3, reps: 8 }] }]
} }])
const state = (extra = {}) => ({ body: 'male', routines: [], week: {}, dayPlan: {}, workouts: [], ...extra })

describe('figura del cliente (fase636)', () => {
  it('una clienta recién llegada pasa a femenino en los dos ajustes', () => {
    const s = state(); send(s, 'female')
    expect(s.body).toBe('female'); expect(figureOf(s)).toBe('female'); expect(s.routines).toHaveLength(1)
  })
  it('un cliente sigue en masculino', () => {
    const s = state(); send(s, 'male')
    expect(s.body).toBe('male'); expect(figureOf(s)).toBe('male')
  })
  it('si después la cambia a mano, otro plan no la pisa', () => {
    const s = state(); send(s, 'female'); s.body = 'male'; send(s, 'female', 37)
    expect(s.body).toBe('male')
  })
  it('lo que ya eligió antes se respeta: diagrama femenino o dibujos puestos a mano', () => {
    const a = state({ body: 'female' }); send(a, 'male'); expect(a.body).toBe('female')
    const b = state({ exFigure: 'male' }); send(b, 'female'); expect(b.body).toBe('male'); expect(figureOf(b)).toBe('male')
  })
  it('si se corrige el sexo en la bitácora, se corrige mientras no la haya tocado', () => {
    const s = state(); send(s, 'male'); send(s, 'female'); expect(s.body).toBe('female')
  })
  it('sin figura o con un valor raro no cambia nada', () => {
    for (const f of [undefined, null, 'mujer', 1]) { const s = state(); send(s, f); expect(s.body).toBe('male'); expect(s.coachFigure).toBeUndefined() }
  })
})
