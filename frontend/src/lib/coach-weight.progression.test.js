// Fase236: en los planes de Aezio el peso lo pone el entrenador. La app solo sube repeticiones
// (o series, en la triple) y nunca cambia el peso sola.
import { describe, it, expect } from 'vitest'
import { nextPrescription, plannedOf } from './progression.js'
import { parseCoachPlan, applyCoachPlan, applyCoachPatch } from './coach-import.js'
import { EXDB, isAssisted } from './exercises.js'

const LIFT = EXDB.find(e => e.bp !== 'cardio' && !['upper legs', 'lower legs', 'back', 'hips', 'glutes'].includes(e.bp) && !['body weight', 'band', 'resistance band'].includes(e.eq) && !isAssisted(e.id)).id
const LIFT2 = EXDB.filter(e => e.bp !== 'cardio' && !['body weight', 'band', 'resistance band'].includes(e.eq) && !isAssisted(e.id))[3].id

const raw = (routines, extra = {}) => ({ opengym_plan: 1, plan_id: 82, name: 'Plan', week: {}, customEx: [], routines, skipped: [], coach_weight: true, ...extra })
const day = (n, ex, extra = {}) => ({ id: `aezio-82-${n}`, name: `Día ${n + 1}`, ex, ...extra })

const session = (cfg, w, reps, extra = {}) => ({
  d: '2026-04-01', routineIds: ['aezio-82-0'],
  entries: [{ id: cfg.id, planned: plannedOf(cfg), target: { ...cfg, ...extra }, sets: reps.map(r => ({ w, r, done: true })) }]
})
const CW = { id: 'aezio-82-0', ex: [], src: { plan: 82, sig: 'x', coachWeight: true } }
const NOCW = { id: 'aezio-82-0', ex: [], src: { plan: 82, sig: 'x' } }

describe('importar un plan con progresión (fase236)', () => {
  const ex = [
    { id: LIFT, sets: 3, reps: 6, plan: '6-8', repsMin: 6, repsMax: 8, weight: 80 },
    { id: LIFT2, sets: 3, reps: 10, plan: '10', weight: 17.5, prog: 'steady' },
    { id: EXDB[7].id, sets: 3, reps: 8, plan: '8-10', repsMin: 8, repsMax: 10, prog: 'triple', setsMax: 6 },
    { id: EXDB[8].id, sets: 3, reps: 8, prog: 'inventada', setsMax: 2 }
  ]
  const plan = parseCoachPlan(raw([day(0, ex, { prog: 'double' })]))
  it('con rango, reps es el tope y se guarda repsMin; con reps fijas, como hoy', () => {
    expect(plan.routines[0].ex[0]).toEqual({ id: LIFT, sets: 3, reps: 8, repsMin: 6, weight: 80 })
    expect(plan.routines[0].ex[1]).toEqual({ id: LIFT2, sets: 3, reps: 10, weight: 17.5, prog: 'steady' })
  })
  it('conserva prog y setsMax válidos; ignora una progresión inventada y un setsMax menor que sets', () => {
    expect(plan.routines[0].ex[2]).toMatchObject({ prog: 'triple', setsMax: 6, repsMin: 8, reps: 10 })
    expect(plan.routines[0].ex[3]).toEqual({ id: EXDB[8].id, sets: 3, reps: 8 })
  })
  it('guarda la progresión de la rutina y src.coachWeight al aplicar', () => {
    const s = { routines: [], week: {}, dayPlan: {} }
    applyCoachPlan(s, plan)
    expect(s.routines[0].prog).toBe('double')
    expect(s.routines[0].src.coachWeight).toBe(true)
    // Reenviar con otra progresión la actualiza
    applyCoachPlan(s, parseCoachPlan(raw([day(0, ex, { prog: 'steady' })])))
    expect(s.routines).toHaveLength(1)
    expect(s.routines[0].prog).toBe('steady')
  })
  it('sin coach_weight en el bundle, src no lo lleva (web antigua)', () => {
    const s = { routines: [], week: {}, dayPlan: {} }
    applyCoachPlan(s, parseCoachPlan(raw([day(0, ex)], { coach_weight: undefined })))
    expect(s.routines[0].src.coachWeight).toBeUndefined()
    expect(s.routines[0].prog).toBeUndefined()
  })
  it('un plan reenviado no borra el incremento ni el descanso propios del cliente (fase 252: solo se quita lo que el entrenador había mandado)', () => {
    const s = { routines: [], week: {}, dayPlan: {} }
    applyCoachPlan(s, plan)
    Object.assign(s.routines[0].ex[0], { restSec: 120, inc: 2.5 })
    const again = parseCoachPlan(raw([day(0, [{ id: LIFT, sets: 4, reps: 8, weight: 85 }])], {}))
    applyCoachPlan(s, again)
    expect(s.routines[0].ex[0]).toEqual({ id: LIFT, sets: 4, reps: 8, weight: 85, restSec: 120, inc: 2.5 })
  })
  it('un patch no borra el incremento ni el descanso propios del cliente (fase 252) y cambia el rango y la progresión', () => {
    const s = { routines: [], week: {}, dayPlan: {} }
    applyCoachPlan(s, plan)
    Object.assign(s.routines[0].ex[0], { restSec: 90, inc: 1.25 })
    const n = applyCoachPatch(s, { changes: [{ routine: 'aezio-82-0', id: LIFT, sets: 3, reps: 8, repsMin: 8, repsMax: 10, prog: 'triple', setsMax: 5, weight: 80 }] })
    expect(n).toBe(1)
    expect(s.routines[0].ex[0]).toEqual({ id: LIFT, sets: 3, reps: 10, repsMin: 8, prog: 'triple', setsMax: 5, weight: 80, restSec: 90, inc: 1.25 })
    // El cliente ya había tocado la rutina (descanso, incremento): sigue contando como tocada
    expect(s.routines[0].src.sig).not.toBe(JSON.stringify(s.routines[0].ex))
  })
  it('un patch sobre una rutina sin tocar la deja como «sin tocar»', () => {
    const s = { routines: [], week: {}, dayPlan: {} }
    applyCoachPlan(s, plan)
    applyCoachPatch(s, { changes: [{ routine: 'aezio-82-0', id: LIFT, sets: 3, reps: 8, repsMin: 8, repsMax: 10, weight: 75 }] })
    expect(s.routines[0].src.sig).toBe(JSON.stringify(s.routines[0].ex))
    expect(s.routines[0].src.coachWeight).toBe(true)
  })
})

describe('progresión con coachWeight: el peso no se mueve', () => {
  const dbl = { id: LIFT, sets: 3, reps: 10, repsMin: 8, weight: 80, prog: 'double' }
  const hist = (...rows) => ({ unit: 'kg', workouts: rows.map((r, i) => ({ ...session(dbl, 80, r), d: `2026-04-0${i + 1}` })) })

  it('double sube repeticiones dentro del rango sin tocar el peso', () => {
    expect(nextPrescription(hist([8, 8, 8]), dbl, CW)).toMatchObject({ kind: 'hold', weight: 80, reps: 9 })
  })
  it('double en el tope: mantiene peso y repeticiones con el aviso (sin coachWeight sube el peso)', () => {
    const S = hist([10, 10, 10])
    const p = nextPrescription(S, dbl, CW)
    expect(p).toMatchObject({ kind: 'hold', weight: 80, reps: 10 })
    expect(p.why[0]).toBe('Ready to go up: your coach will adjust the weight.')
    expect(nextPrescription(S, dbl, NOCW)).toMatchObject({ kind: 'up', weight: 82.5, reps: 8 })
  })
  it('fallos repetidos nunca descargan: mantiene con el aviso', () => {
    const S = hist([6, 6, 6], [6, 6, 6], [6, 6, 6], [6, 6, 6])
    const p = nextPrescription(S, dbl, CW)
    expect(p.kind).toBe('hold')
    expect(p.weight).toBe(80)
    expect(p.why[0]).toBe('Several sessions below target: keep the weight, your coach will review it.')
    expect(nextPrescription(S, dbl, NOCW).kind).toBe('deload')
  })
  it('steady sube hasta el tope y ahí mantiene con el aviso', () => {
    const st = { ...dbl, prog: 'steady' }
    expect(nextPrescription(hist([10, 10, 10]), st, CW)).toMatchObject({ kind: 'hold', weight: 80, reps: 10 })
    expect(nextPrescription(hist([10, 10, 10]), st, CW).why[0]).toMatch(/^Ready to go up/)
  })
  it('linear mantiene el peso al acertar y al fallar', () => {
    const lin = { id: LIFT, sets: 3, reps: 5, weight: 80, prog: 'linear' }
    const ok = { unit: 'kg', workouts: [session(lin, 80, [5, 5, 5])] }
    expect(nextPrescription(ok, lin, CW)).toMatchObject({ kind: 'hold', weight: 80 })
    expect(nextPrescription(ok, lin, NOCW)).toMatchObject({ kind: 'up', weight: 82.5 })
    const bad = { unit: 'kg', workouts: [1, 2, 3, 4].map(i => ({ ...session(lin, 80, [3, 3, 3]), d: `2026-04-0${i}` })) }
    expect(nextPrescription(bad, lin, CW)).toMatchObject({ kind: 'hold', weight: 80 })
  })
  it('triple añade series hasta setsMax y ahí mantiene con el aviso', () => {
    const tri = { id: LIFT, sets: 3, reps: 10, repsMin: 8, setsMax: 4, weight: 60, prog: 'triple' }
    const S1 = { unit: 'kg', workouts: [session(tri, 60, [10, 10, 10], { rowReps: [10, 10, 10] })] }
    const p1 = nextPrescription(S1, tri, CW)
    expect(p1).toMatchObject({ kind: 'up', weight: 60, sets: 4 })
    const S2 = { unit: 'kg', workouts: [session(tri, 60, [10, 10, 10, 10], { rowReps: [10, 10, 10, 10] })] }
    const p2 = nextPrescription(S2, tri, CW)
    expect(p2).toMatchObject({ kind: 'hold', weight: 60 })
    expect(p2.why[0]).toMatch(/^Ready to go up/)
    expect(nextPrescription(S2, tri, NOCW)).toMatchObject({ kind: 'up', weight: 62.5 })
  })
  it('undulating sin peso pautado: la rotación elige repeticiones y peso (fase 605)', () => {
    const und = { id: LIFT, sets: 3, reps: 10, prog: 'undulating' }
    const S = { unit: 'kg', workouts: [session(und, 60, [10, 10, 10], { dup: 0 })] }
    const heavy = nextPrescription(S, und, CW)
    expect(heavy.reps).toBe(6)
    expect(heavy.weight).toBeGreaterThan(60)
    expect(nextPrescription(S, und, NOCW).weight).toBe(heavy.weight)
  })
  it('undulating con coachWeight mantiene el peso pautado', () => {
    const und = { id: LIFT, sets: 3, reps: 5, weight: 70, prog: 'undulating' }
    const S = { unit: 'kg', workouts: [session(und, 70, [5, 5, 5])] }
    const p = nextPrescription(S, und, CW)
    expect(p.weight).toBe(70)
    expect(p.kind).toBe('hold')
  })
  it('la fase235 sigue: si el entrenador cambia el peso, manda y double empieza en repsMin', () => {
    const S = hist([10, 10, 10])
    const p = nextPrescription(S, { ...dbl, weight: 70 }, CW)
    expect(p).toMatchObject({ kind: 'hold', weight: 70, reps: 8 })
  })
  it('lo levantado distinto del peso pautado no cambia el peso', () => {
    const S = { unit: 'kg', workouts: [session(dbl, 75, [9, 9, 9])] }
    expect(nextPrescription(S, dbl, CW)).toMatchObject({ weight: 80 })
  })
})
