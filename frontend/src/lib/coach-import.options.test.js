import { describe, it, expect } from 'vitest'
import { parseCoachPlan, applyCoachPlan, applyCoachPatch } from './coach-import.js'
import { EXIDX } from './exercises.js'

// Fase 239 (fase A): las opciones del ejercicio que fija el entrenador llegan a la app.
const raw = ex => ({ opengym_plan: 1, plan_id: 36, name: 'Plan', week: {}, customEx: [], skipped: [], routines: [{ id: 'aezio-36-0', name: 'Día 1', ex }] })
const exOf = ex => parseCoachPlan(raw(ex)).routines[0].ex

describe('opciones del ejercicio del entrenador al importar un plan', () => {
  it('los ids de los ejemplos existen', () => {
    for (const id of ['1299', '1301', '0596']) expect(EXIDX[id]).toBeTruthy()
  })

  it('rest-pause con tempo, calentamiento propio y nota', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 6, weight: 80, restSec: 120, tempo: '3-0-1-0', intensifier: { type: 'restpause', restSec: 30 }, warmup: { mode: 'own', rows: [{ pct: 40, reps: 10 }, { pct: 60, reps: 5 }] }, note: 'Objetivo: RIR 2 · Controla la bajada' }])
    expect(e).toEqual({
      id: '1299', sets: 3, reps: 6, weight: 80, restSec: 120, tempo: '3-0-1-0',
      intensifier: { type: 'restpause', totalReps: 6, restSec: 30 },
      warmup: 'own', warmupRows: [{ wp: 40, r: 10 }, { wp: 60, r: 5 }],
      note: 'Objetivo: RIR 2 · Controla la bajada'
    })
  })

  it('drop set sin calentamiento', () => {
    const [e] = exOf([{ id: '1301', sets: 3, reps: 8, weight: 80, restSec: 90, intensifier: { type: 'dropset', count: 1, pct: 20 }, warmup: { mode: 'none' }, note: 'Objetivo: RPE 8' }])
    expect(e).toEqual({ id: '1301', sets: 3, reps: 8, weight: 80, restSec: 90, intensifier: { type: 'dropset', count: 1, pct: 20 }, warmup: 'none', note: 'Objetivo: RPE 8' })
  })

  it('cluster con calentamiento automático y tempo con X', () => {
    const [e] = exOf([{ id: '0596', sets: 3, reps: 10, weight: 17.5, restSec: 90, tempo: 'X-1-2-0', intensifier: { type: 'cluster', restSec: 20 }, warmup: { mode: 'auto' }, note: 'Objetivo: RIR 1 · Pausa de 15 s' }])
    expect(e).toEqual({ id: '0596', sets: 3, reps: 10, weight: 17.5, restSec: 90, tempo: 'X-1-2-0', intensifier: { type: 'cluster', size: 3, restSec: 20 }, warmup: 'auto', note: 'Objetivo: RIR 1 · Pausa de 15 s' })
  })

  it('valores inválidos se ignoran', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, restSec: 2, tempo: '9-9', intensifier: { type: 'superset' }, warmup: { mode: 'own', rows: [{ pct: 0, reps: 10 }, { pct: 50, reps: 99 }, null] }, note: '   ' }])
    expect(e).toEqual({ id: '1299', sets: 3, reps: 8 })
    const [f] = exOf([{ id: '1299', sets: 3, reps: 8, restSec: 9999, tempo: '0-0-0-0', warmup: { mode: 'raro' }, note: 'x'.repeat(400) }])
    expect(f.restSec).toBeUndefined()
    expect(f.tempo).toBeUndefined()
    expect(f.warmup).toBeUndefined()
    expect(f.note.length).toBe(280)
  })

  it('solo guarda warmup/restSec/note en cardio y ni tempo ni intensificador en tiempo', () => {
    const cardio = Object.values(EXIDX).find(e => e.bp === 'cardio').id
    const [c, t] = exOf([
      { id: cardio, sets: 1, mode: 'time', sec: 600, restSec: 60, tempo: '3-0-1-0', warmup: { mode: 'auto' }, note: 'Suave' },
      { id: '1299', sets: 3, mode: 'time', sec: 40, tempo: '3-0-1-0', intensifier: { type: 'dropset' }, warmup: { mode: 'none' } }
    ])
    expect(c).toEqual({ id: cardio, sets: 1, min: 10, restSec: 60, note: 'Suave' })
    expect(t).toEqual({ id: '1299', sets: 3, mode: 'time', sec: 40, warmup: 'none' })
  })
})

describe('reenvío y ajustes', () => {
  const plan = ex => parseCoachPlan(raw(ex))
  const withMine = () => {
    const s = { routines: [], week: {}, dayPlan: {}, workouts: [] }
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 6, restSec: 120, tempo: '3-0-1-0', intensifier: { type: 'restpause', restSec: 30 }, warmup: { mode: 'own', rows: [{ pct: 50, reps: 5 }] }, note: 'Hola' }]))
    Object.assign(s.routines[0].ex[0], { inc: 2.5, sg: 'mio', warmupRestSec: 40 })
    return s
  }

  it('un reenvío sin esas claves las quita y conserva lo del cliente', () => {
    const s = withMine()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 6 }]))
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 3, reps: 6, inc: 2.5, sg: 'mio', warmupRestSec: 40 })
  })

  it('un calentamiento del entrenador sustituye al contador antiguo; sin él, se conserva', () => {
    const s = withMine()
    s.routines[0].ex[0].warmupSets = 2
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 6, warmup: { mode: 'auto' } }]))
    expect(s.routines[0].ex[0].warmupSets).toBeUndefined()
    expect(s.routines[0].ex[0].warmup).toBe('auto')
    expect(s.routines[0].ex[0].warmupRows).toBeUndefined()
    s.routines[0].ex[0].warmupSets = 2
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 6 }]))
    expect(s.routines[0].ex[0].warmupSets).toBe(2)
  })

  it('el descanso del entrenador quita «sin temporizador» del cliente', () => {
    const s = withMine()
    delete s.routines[0].ex[0].restSec
    s.routines[0].ex[0].restOff = true
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 6, restSec: 90 }]))
    expect(s.routines[0].ex[0].restOff).toBeUndefined()
    expect(s.routines[0].ex[0].restSec).toBe(90)
  })

  it('un patch actualiza las opciones y quita las que ya no llegan', () => {
    const s = withMine()
    const n = applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 4, reps: 5, weight: 90, restSec: 150, tempo: '2-1-1-0', intensifier: { type: 'dropset', count: 2, pct: 15 }, warmup: { mode: 'none' }, note: 'Nueva' }] })
    expect(n).toBe(1)
    expect(s.routines[0].ex[0]).toMatchObject({ sets: 4, reps: 5, weight: 90, restSec: 150, tempo: '2-1-1-0', intensifier: { type: 'dropset', count: 2, pct: 15 }, warmup: 'none', note: 'Nueva', inc: 2.5, sg: 'mio' })
    expect(s.routines[0].ex[0].warmupRows).toBeUndefined()
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 4, reps: 5, weight: 90 }] })
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 4, reps: 5, weight: 90, inc: 2.5, sg: 'mio', warmupRestSec: 40 })
  })

  it('un patch con valores inválidos los ignora', () => {
    const s = withMine()
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 3, reps: 6, restSec: 'mucho', tempo: 'zz', intensifier: { type: 'otro' }, warmup: { mode: 'own', rows: [] }, note: 5 }] })
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 3, reps: 6, inc: 2.5, sg: 'mio', warmupRestSec: 40 })
  })
})
