import { describe, it, expect } from 'vitest'
import { nextPrescription, plannedOf, planChanged } from './progression.js'
import { applyCoachPatch, applyCoachPlan } from './coach-import.js'
import { EXDB, isAssisted } from './exercises.js'

// Un ejercicio con carga normal (no asistido, no peso corporal)
const LIFT = EXDB.find(e => e.bp !== 'cardio' && !['upper legs', 'lower legs', 'back', 'hips', 'glutes'].includes(e.bp) && !['body weight', 'band', 'resistance band'].includes(e.eq) && !isAssisted(e.id)).id
const CARDIO = EXDB.find(e => e.bp === 'cardio').id

// Sesión de 3 x 5 a 100 kg ya hecha con la pauta de la rutina
const session = (cfg, w, reps) => ({
  d: '2026-04-01', routineIds: ['aezio-1-0'],
  entries: [{ id: cfg.id, planned: plannedOf(cfg), target: { ...cfg }, sets: reps.map(r => ({ w, r, done: true })) }]
})
const coachRoutine = cfg => ({ id: 'aezio-1-0', name: 'Día 1', ex: [{ ...cfg }], src: { plan: 1, sig: 'x' } })
const ownRoutine = cfg => ({ id: 'mia', name: 'Mía', ex: [{ ...cfg }] })

describe('el peso que manda el entrenador gana al historial (fase235)', () => {
  const base = { id: LIFT, sets: 3, reps: 5, weight: 100, prog: 'linear' }
  const S = { unit: 'kg', workouts: [session(base, 100, [5, 5, 5])] }

  it('(a) un ajuste que solo baja el peso a 80 manda en la siguiente sesión', () => {
    const st = { routines: [coachRoutine(base)] }
    expect(applyCoachPatch(st, { changes: [{ routine: 'aezio-1-0', id: LIFT, sets: 3, reps: 5, weight: 80 }] })).toBe(1)
    const cfg = st.routines[0].ex[0]
    expect(cfg.weight).toBe(80)
    const p = nextPrescription(S, cfg, st.routines[0])
    expect(p).toMatchObject({ kind: 'hold', weight: 80 })
    expect(p.why[0]).toBe('Plan changed, so starting from your new target.')
  })

  it('(a) lo mismo con un plan reenviado (applyCoachPlan)', () => {
    const st = { routines: [coachRoutine(base)], week: {}, dayPlan: {} }
    applyCoachPlan(st, { planId: 1, routines: [{ id: 'aezio-1-0', name: 'Día 1', ex: [{ id: LIFT, sets: 3, reps: 5, weight: 80, prog: 'linear' }] }] })
    expect(nextPrescription(S, st.routines[0].ex[0], st.routines[0])).toMatchObject({ kind: 'hold', weight: 80 })
  })

  it('(b) con double, el peso nuevo empieza en el mínimo del rango', () => {
    const cfg = { id: LIFT, sets: 3, reps: 12, repsMin: 8, weight: 100, prog: 'double' }
    const S2 = { unit: 'kg', workouts: [session(cfg, 100, [12, 12, 12])] }
    const p = nextPrescription(S2, { ...cfg, weight: 80 }, coachRoutine({ ...cfg, weight: 80 }))
    expect(p).toMatchObject({ kind: 'hold', weight: 80, reps: 8 })
  })

  it('(c) una rutina propia (sin src): cambiar solo el peso no reinicia nada, como antes', () => {
    const p = nextPrescription(S, { ...base, weight: 80 }, ownRoutine({ ...base, weight: 80 }))
    expect(p).toMatchObject({ kind: 'up', weight: 102.5 })
    expect(planChanged(plannedOf(base), { ...base, weight: 80 })).toBe(false)
  })

  it('(d) sin cambios del entrenador la progresión sigue igual', () => {
    expect(nextPrescription(S, base, coachRoutine(base))).toMatchObject({ kind: 'up', weight: 102.5 })
    // un peso quitado o a 0 no cuenta como cambio
    expect(nextPrescription(S, { ...base, weight: 0 }, coachRoutine(base)).kind).toBe('up')
    expect(planChanged(plannedOf(base), { ...base, weight: undefined }, { withWeight: true })).toBe(false)
  })

  it('(e) tras entrenar con el peso nuevo, la progresión vuelve a ser la normal desde ahí', () => {
    const cfg = { ...base, weight: 80 }
    const S3 = { unit: 'kg', workouts: [...S.workouts, session(cfg, 80, [5, 5, 5])] }
    expect(nextPrescription(S3, cfg, coachRoutine(cfg))).toMatchObject({ kind: 'up', weight: 82.5 })
  })

  it('una sesión sin sello de plan (antigua) no cambia nada', () => {
    const old = { unit: 'kg', workouts: [{ ...S.workouts[0], entries: [{ ...S.workouts[0].entries[0], planned: undefined }] }] }
    expect(nextPrescription(old, { ...base, weight: 80 }, coachRoutine(base)).kind).toBe('up')
  })

  it('el cardio no se ve afectado', () => {
    const cfg = { id: CARDIO, sets: 1, min: 20 }
    expect(planChanged(plannedOf(cfg), { ...cfg, weight: 5 }, { withWeight: true })).toBe(false)
  })

  it('con la política apagada no hay prescripción', () => {
    expect(nextPrescription(S, { ...base, weight: 80, prog: 'off' }, coachRoutine(base)).kind).toBe('off')
  })
})
