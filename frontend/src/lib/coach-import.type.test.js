// Fase238: el tipo de rutina que fija el entrenador (circuit, amrap, emom, intervals, runwalk) llega a la app
// con la misma forma que cuando se elige en la pantalla de la rutina.
import { describe, it, expect } from 'vitest'
import { parseCoachPlan, applyCoachPlan, applyCoachPending } from './coach-import.js'
import { EXDB } from './exercises.js'
import { defaultCircuit, setCircuitAndSets, rememberRegular, roundsPerStation, circuitOf, RUNWALK } from './circuit.js'

const [a, b, c] = EXDB.filter(e => e.bp !== 'cardio').map(e => e.id)
const raw = routines => ({ opengym_plan: 1, plan_id: 36, name: 'Plan', week: {}, customEx: [], routines, skipped: [] })
const day = (n, type, ex = [{ id: a, sets: 3, reps: 8 }, { id: b, sets: 3, reps: 8 }]) => ({ id: `aezio-36-${n}`, name: `Día ${n + 1}`, ex, ...(type !== undefined ? { type } : {}) })
const apply = (s, type, ex) => { applyCoachPlan(s, parseCoachPlan(raw([day(0, type, ex)]))); return s.routines.find(r => r.id === 'aezio-36-0') }
const fresh = () => ({ routines: [], week: {}, dayPlan: {}, workouts: [] })

// Lo que hace la pantalla al elegir el tipo (RoutineEdit.pickRoutineType + saveGroup), sobre una rutina regular
const byUi = (mode, cfgOverride) => {
  const ex = [{ id: a, sets: 3, reps: 8 }, { id: b, sets: 3, reps: 8 }]
  rememberRegular(ex)
  for (const e of ex) e.sg = 'sgX'
  setCircuitAndSets(ex, 'sgX', cfgOverride || defaultCircuit(mode))
  return ex
}
const groupOf = r => ({ sgs: new Set(r.ex.map(e => e.sg)).size, circuits: r.ex.map(e => e.sgCircuit), sets: r.ex.map(e => e.sets) })

describe('tipo de rutina del entrenador', () => {
  it.each([
    ['circuit', { mode: 'circuit', rounds: 3, gap: 15 }],
    ['amrap', { mode: 'amrap', cap: 600 }],
    ['emom', { mode: 'emom', every: 60, count: 10 }],
    ['intervals', { mode: 'intervals', work: 20, rest: 10, rounds: 8 }]
  ])('%s: mismo grupo y misma sgCircuit que la pantalla', (mode, type) => {
    const r = apply(fresh(), type)
    const ui = byUi(mode, type)
    expect(new Set(r.ex.map(e => e.sg)).size).toBe(1)
    expect(r.ex[0].sg).toBeTruthy()
    expect(r.ex.map(e => e.sgCircuit)).toEqual(ui.map(e => e.sgCircuit))
    expect(r.ex.map(e => e.sets)).toEqual(ui.map(e => e.sets))
    expect(circuitOf(r.ex, [0, 1])).toEqual(type.mode === 'intervals' ? { ...type } : type)
    expect(r.src.sig).toBe(JSON.stringify(r.ex))
  })

  it('con los valores por defecto da lo mismo que defaultCircuit de la pantalla', () => {
    expect(apply(fresh(), { mode: 'circuit', rounds: 3, gap: 15 }).ex[0].sgCircuit).toEqual(defaultCircuit('circuit'))
    expect(apply(fresh(), { mode: 'amrap', cap: 600 }).ex[0].sgCircuit).toEqual(defaultCircuit('amrap'))
    expect(apply(fresh(), { mode: 'emom', every: 60, count: 10 }).ex[0].sgCircuit).toEqual(defaultCircuit('emom'))
    expect(apply(fresh(), { mode: 'runwalk', level: 1 }).ex[0].sgCircuit).toEqual(defaultCircuit('runwalk'))
  })

  it('el EMOM reparte los intervalos entre las estaciones como la pantalla (10 intervalos, 2 ejercicios, 5 series)', () => {
    const r = apply(fresh(), { mode: 'emom', every: 60, count: 10 })
    expect(roundsPerStation(r.ex[0].sgCircuit, 2)).toBe(5)
    expect(r.ex.map(e => e.sets)).toEqual([5, 5])
  })

  it('runwalk: programa de correr/caminar del nivel pedido, con sus series', () => {
    const r = apply(fresh(), { mode: 'runwalk', level: 4 })
    const cfg = r.ex[0].sgCircuit
    expect(cfg).toMatchObject({ mode: 'intervals', program: 'runwalk', level: 4, n: 0, ...RUNWALK[3] })
    expect(r.ex.every(e => e.sets === RUNWALK[3].rounds && e.sg === r.ex[0].sg)).toBe(true)
  })

  it('runwalk repetido con el mismo nivel conserva el avance del cliente; con otro nivel, empieza en 0', () => {
    const s = fresh()
    apply(s, { mode: 'runwalk', level: 2 })
    s.routines[0].ex.forEach(e => { e.sgCircuit.n = 2 })
    expect(apply(s, { mode: 'runwalk', level: 2 }).ex[0].sgCircuit.n).toBe(2)
    expect(apply(s, { mode: 'runwalk', level: 3 }).ex[0].sgCircuit).toMatchObject({ level: 3, n: 0 })
  })

  it('un type inválido se ignora y el plan se aplica como normal', () => {
    for (const bad of [{ mode: 'zumba' }, 'circuit', 7, [], null, {}, { rounds: 3 }]) {
      const plan = parseCoachPlan(raw([day(0, bad)]))
      expect(plan.routines[0].type).toBeUndefined()
      const r = apply(fresh(), bad)
      expect(r.ex.length).toBe(2)
      expect(r.ex.every(e => !e.sg && !e.sgCircuit)).toBe(true)
      expect(r.src.coachType).toBeUndefined()
    }
  })

  it('los valores fuera de rango se recortan', () => {
    expect(apply(fresh(), { mode: 'circuit', rounds: 999, gap: -5 }).ex[0].sgCircuit).toEqual({ mode: 'circuit', rounds: 50, gap: 0 })
    expect(apply(fresh(), { mode: 'amrap', cap: 5 }).ex[0].sgCircuit).toEqual({ mode: 'amrap', cap: 60 })
    expect(apply(fresh(), { mode: 'emom', every: 5, count: 500 }).ex[0].sgCircuit).toEqual({ mode: 'emom', every: 10, count: 99 })
    expect(apply(fresh(), { mode: 'intervals', work: 99999, rest: 9999, rounds: 0 }).ex[0].sgCircuit).toEqual({ mode: 'intervals', work: 3600, rest: 600, rounds: 1 })
    expect(apply(fresh(), { mode: 'runwalk', level: 99 }).ex[0].sgCircuit.level).toBe(RUNWALK.length)
    expect(apply(fresh(), { mode: 'runwalk', level: 0 }).ex[0].sgCircuit.level).toBe(1)
  })

  it('pasar de type a Normal quita el grupo del coach, y las series vuelven a ser las del entrenador', () => {
    const s = fresh()
    apply(s, { mode: 'emom', every: 60, count: 10 })
    const r = apply(s, undefined)
    expect(r.ex.every(e => !e.sg && !e.sgCircuit && !e.sgName && !e.sgRest && !e.preType)).toBe(true)
    expect(r.ex.map(e => e.sets)).toEqual([3, 3])
    expect(r.src.coachType).toBeUndefined()
  })

  it('sin type no se tocan las superseries del cliente en una rutina del coach', () => {
    const s = fresh()
    apply(s, undefined)
    const r = s.routines[0]
    r.ex[0].sg = 'miSuper'; r.ex[1].sg = 'miSuper'; r.ex[0].sgName = 'Mi super'; r.ex[1].sgName = 'Mi super'
    const again = apply(s, undefined)
    expect(again.ex.map(e => e.sg)).toEqual(['miSuper', 'miSuper'])
    expect(again.ex[0].sgName).toBe('Mi super')
  })

  it('con type manda el coach, aunque el cliente tuviera su superserie', () => {
    const s = fresh()
    apply(s, undefined)
    s.routines[0].ex.forEach(e => { e.sg = 'miSuper'; e.sgName = 'Mi super'; e.sgRest = 30 })
    const r = apply(s, { mode: 'amrap', cap: 300 })
    expect(r.ex.every(e => e.sg === r.ex[0].sg && e.sg !== 'miSuper' && !e.sgName && !e.sgRest)).toBe(true)
    expect(r.ex[0].sgCircuit).toEqual({ mode: 'amrap', cap: 300 })
  })

  it('reenviar el mismo type no duplica grupos y el grupo es uno solo con tres ejercicios', () => {
    const s = fresh()
    const ex3 = [{ id: a, sets: 3, reps: 8 }, { id: b, sets: 3, reps: 8 }, { id: c, sets: 3, reps: 8 }]
    apply(s, { mode: 'circuit', rounds: 4, gap: 10 }, ex3)
    const r = apply(s, { mode: 'circuit', rounds: 4, gap: 10 }, ex3)
    expect(groupOf(r)).toEqual({ sgs: 1, circuits: [{ mode: 'circuit', rounds: 4, gap: 10 }, { mode: 'circuit', rounds: 4, gap: 10 }, { mode: 'circuit', rounds: 4, gap: 10 }], sets: [4, 4, 4] })
  })

  it('pasa también por la cola en espera del entrenador (kind plan)', () => {
    const s = fresh()
    applyCoachPending(s, [{ kind: 'plan', bundle: raw([day(0, { mode: 'amrap', cap: 900 })]) }])
    expect(s.routines[0].ex[0].sgCircuit).toEqual({ mode: 'amrap', cap: 900 })
  })
})
