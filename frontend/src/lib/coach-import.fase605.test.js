import { describe, it, expect } from 'vitest'
import { parseCoachPlan, applyCoachPlan, applyCoachPatch } from './coach-import.js'
import { backupSlotConfig } from './routine-backups.js'
import { barWeightFor, usesSmallBar } from './bar.js'
import { baseWeightFor, loadKindFor } from './plates.js'
import { EXIDX, EXDB } from './exercises.js'
import { convertWeight } from './units.js'

// Fase 605: descansos propios, cardio, superseries, pirámide, distancia, sustitutos con pauta, mancuernas, bandas y barra o máquina.
const raw = (ex, extra = {}) => ({ opengym_plan: 1, plan_id: 36, name: 'Plan', week: {}, customEx: [], skipped: [], routines: [{ id: 'aezio-36-0', name: 'Día 1', ex, ...extra }] })
const plan = (ex, unit = 'kg', extra) => parseCoachPlan(raw(ex, extra), unit)
const one = (e, unit) => plan([e], unit).routines[0].ex[0]
const fresh = (unit = 'kg') => ({ routines: [], week: {}, dayPlan: {}, workouts: [], unit })
const apply = (s, ex, extra) => { applyCoachPlan(s, plan(ex, s.unit, extra)); return s.routines[0].ex }
const groupBySg = list => {
  const g = {}
  list.forEach((e, i) => { if (e.sg) (g[e.sg] = g[e.sg] || []).push(i) })
  return Object.values(g)
}
const BENCH = '0025', CURL = '0031', PRESS = '0739'
const TREADMILL = EXDB.find(e => e.bp === 'cardio' && /treadmill/.test(e.n)).id
const BIKE = EXDB.find(e => e.eq === 'stationary bike').id
const DUMB = EXDB.find(e => e.eq === 'dumbbell').id
const BAND = EXDB.find(e => e.eq === 'band').id

describe('opciones nuevas del entrenador', () => {
  it('los tres descansos, y el de entre lados solo con «por lado»', () => {
    const rests = { warmupRestSec: 60, sideRestSec: 20, nextRestSec: 180 }
    expect(one({ id: BENCH, sets: 3, reps: 8, ...rests })).toEqual({ id: BENCH, sets: 3, reps: 8, warmupRestSec: 60, nextRestSec: 180 })
    expect(one({ id: BENCH, sets: 3, reps: 16, side: true, ...rests }).sideRestSec).toBe(20)
    expect(one({ id: BENCH, sets: 3, reps: 8, warmupRestSec: 2, nextRestSec: 900 })).toEqual({ id: BENCH, sets: 3, reps: 8 })
  })

  it('cardio: velocidad siempre, inclinación y nivel solo donde existen', () => {
    expect(one({ id: TREADMILL, sets: 1, mode: 'time', sec: 1200, speed: 8, incline: 1.5, level: 4 })).toEqual({ id: TREADMILL, sets: 1, min: 20, speed: 8, incline: 1.5 })
    expect(one({ id: BIKE, sets: 1, mode: 'time', sec: 1200, incline: 3, level: 6 })).toEqual({ id: BIKE, sets: 1, min: 20, level: 6 })
  })

  it('drop set solo en la última', () => {
    expect(one({ id: BENCH, sets: 3, reps: 8, intensifier: { type: 'dropset', count: 2, pct: 25, on: 'last' } }).intensifier).toEqual({ type: 'dropset', count: 2, pct: 25, on: 'last' })
  })

  it('pirámide: manda sobre series y repeticiones, y no lleva intensificador ni back-off', () => {
    const e = { id: BENCH, sets: 3, reps: 12, weight: 40, pyramid: [12, 10, 8, 'max'], pyramidWeight: [40, 45, 50, 40], pyramidRest: [60, 60, 120, 0], backoff: true, lastToFailure: true, intensifier: { type: 'dropset' } }
    expect(one(e)).toEqual({ id: BENCH, sets: 4, reps: 12, weight: 40, pyramid: [12, 10, 8, 'max'], pyramidWeight: [40, 45, 50, 40], pyramidRest: [60, 60, 120, 0] })
    expect(one(e, 'lb').pyramidWeight[0]).toBe(convertWeight(40, 'kg', 'lb'))
  })

  it('distancia en metros', () => {
    expect(one({ id: DUMB, sets: 4, mode: 'distance', m: 40, weight: 24, tempo: '3-0-1-0', side: true })).toEqual({ id: DUMB, sets: 4, mode: 'distance', m: 40, weight: 24 })
  })

  it('mancuernas, isométrico y bandas solo donde tocan', () => {
    expect(one({ id: DUMB, sets: 3, reps: 8, dbLoad: 'each' }).dbLoad).toBe('each')
    expect(one({ id: BENCH, sets: 3, reps: 8, dbLoad: 'each', band: 'b-red' })).toEqual({ id: BENCH, sets: 3, reps: 8 })
    expect(one({ id: BENCH, sets: 3, mode: 'time', sec: 40, autoHold: true }).autoHold).toBe(true)
    const s = fresh()
    expect(apply(s, [{ id: BAND, sets: 3, reps: 12, band: 'b-red' }])[0].bands).toEqual(['b-red'])
    expect(s.bands.map(b => b.id)).toEqual(['b-red'])
  })

  it('sustituto con pauta propia, también en libras', () => {
    const e = { id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL], subCfg: { [DUMB]: { sets: 4, repsMin: 10, repsMax: 12, weight: 20 }, 9999999: { sets: 2 } } }
    expect(one(e).subCfg).toEqual({ [DUMB]: { sets: 4, reps: 12, repsMin: 10, weight: 20 } })
    expect(one(e, 'lb').subCfg[DUMB].weight).toBe(convertWeight(20, 'kg', 'lb'))
  })

  it('el sustituto con pauta propia hereda el descanso y el objetivo, y nada más (fase 623)', () => {
    const main = { id: BENCH, sets: 4, reps: 6, restSec: 180, note: 'Objetivo: RIR 2', tempo: '3:0:1', lastToFailure: true, nextRestSec: 240, subs: [DUMB, TREADMILL] }
    const own = { [DUMB]: { sets: 3, repsMin: 6, repsMax: 8, weight: 60 }, [TREADMILL]: { sets: 1, mode: 'time', sec: 600 } }
    const ex = one({ ...main, subCfg: own })
    expect(ex.subCfg[DUMB]).toEqual({ sets: 3, reps: 8, repsMin: 6, weight: 60, restSec: 180, note: 'Objetivo: RIR 2' })
    expect(ex.subCfg[TREADMILL]).toEqual({ sets: 1, min: 10, restSec: 180, note: 'Objetivo: RIR 2' })
    // Lo que abre la app al pulsar el sustituto en el entreno
    expect(backupSlotConfig(ex, DUMB, fresh(), 'aezio-36-0')).toMatchObject({ id: DUMB, sets: 3, restSec: 180, note: 'Objetivo: RIR 2' })
  })
})

describe('reenvíos: lo del entrenador se quita, lo del cliente se queda', () => {
  it('descansos y pirámide', () => {
    const s = fresh()
    apply(s, [{ id: BENCH, sets: 3, reps: 12, pyramid: [12, 10], nextRestSec: 180 }])
    s.routines[0].ex[0].warmupRestSec = 90
    s.routines[0].ex[0].nextRestOff = true
    expect(apply(s, [{ id: BENCH, sets: 3, reps: 8 }])[0]).toEqual({ id: BENCH, sets: 3, reps: 8, warmupRestSec: 90, nextRestOff: true })
    expect(apply(s, [{ id: BENCH, sets: 3, reps: 8, nextRestSec: 120 }])[0].nextRestOff).toBeUndefined()
  })

  it('la pauta de un sustituto del entrenador no borra la que puso el cliente en otro', () => {
    const s = fresh()
    apply(s, [{ id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL] }])
    s.routines[0].ex[0].subCfg = { [CURL]: { sets: 2, reps: 15 } }
    expect(apply(s, [{ id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL], subCfg: { [DUMB]: { sets: 4, reps: 10 } } }])[0].subCfg)
      .toEqual({ [CURL]: { sets: 2, reps: 15 }, [DUMB]: { sets: 4, reps: 10 } })
  })

  it('un segundo envío o ajuste respeta la pauta del cliente en otro sustituto y quita la del entrenador (fase 624)', () => {
    const s = fresh()
    const base = { id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL] }
    const coach = { ...base, subCfg: { [DUMB]: { sets: 4, reps: 10 } } }
    const mine = { sets: 2, reps: 15, restSec: 45 }
    const now = () => s.routines[0].ex[0].subCfg
    const patch = c => { applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', ...c }] }); return now() }
    apply(s, [coach])
    s.routines[0].ex[0].subCfg = { ...now(), [CURL]: mine }
    expect(apply(s, [coach])[0].subCfg).toEqual({ [CURL]: mine, [DUMB]: { sets: 4, reps: 10 } })
    expect(patch({ ...coach, restSec: 120 })).toEqual({ [CURL]: mine, [DUMB]: { sets: 4, reps: 10, restSec: 120 } })
    expect(patch(base)).toEqual({ [CURL]: mine })
    expect(apply(s, [base])[0].subCfg).toEqual({ [CURL]: mine })
    // En el mismo sustituto manda el entrenador, y si deja de estar en la lista se va su pauta
    expect(patch({ ...base, subCfg: { [CURL]: { sets: 5, reps: 5 } } })).toEqual({ [CURL]: { sets: 5, reps: 5 } })
    expect(patch({ ...base, subs: [DUMB] })).toBeUndefined()
  })

  it('una rutina enviada antes de la fase 624 no deja pautas viejas del entrenador (fase 624)', () => {
    const s = fresh()
    const base = { id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL] }
    apply(s, [{ ...base, subCfg: { [DUMB]: { sets: 4, reps: 10 } } }])
    s.routines[0].src.coachKeys[BENCH] = s.routines[0].src.coachKeys[BENCH].filter(k => !k.includes(':'))
    expect(apply(s, [base])[0].subCfg).toBeUndefined()
  })

  it('un ajuste cambia también el descanso y el objetivo del sustituto, y los quita si ya no llegan (fase 623)', () => {
    const s = fresh()
    const base = { id: BENCH, sets: 3, reps: 8, subs: [DUMB, CURL], subCfg: { [DUMB]: { sets: 4, reps: 10 } } }
    apply(s, [{ ...base, restSec: 180, note: 'Objetivo: RIR 2' }])
    const patch = more => { applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', ...base, ...more }] }); return s.routines[0].ex[0].subCfg }
    expect(patch({ restSec: 120, note: 'Objetivo: RIR 1' })).toEqual({ [DUMB]: { sets: 4, reps: 10, restSec: 120, note: 'Objetivo: RIR 1' } })
    expect(patch({})[DUMB]).toEqual({ sets: 4, reps: 10 })
  })

  it('un ajuste (patch) lleva pirámide con su peso en libras y la distancia', () => {
    const s = fresh('lb')
    apply(s, [{ id: BENCH, sets: 3, reps: 8 }, { id: DUMB, sets: 3, reps: 8 }])
    applyCoachPatch(s, { changes: [
      { routine: 'aezio-36-0', id: BENCH, sets: 2, reps: 12, pyramid: [12, 8], pyramidWeight: [40, 50] },
      { routine: 'aezio-36-0', id: DUMB, sets: 3, mode: 'distance', m: 30 }] })
    expect(s.routines[0].ex[0].pyramidWeight).toEqual([convertWeight(40, 'kg', 'lb'), convertWeight(50, 'kg', 'lb')])
    expect(s.routines[0].ex[1]).toMatchObject({ mode: 'distance', m: 30 })
  })
})

describe('superseries', () => {
  const ex = links => [BENCH, CURL, DUMB, PRESS].map((id, i) => ({ id, sets: 3, reps: 8, ...(links.includes(i) ? { ss: true } : {}) }))
  it('une parejas y cadenas, y se rehace en cada envío', () => {
    const s = fresh()
    expect(groupBySg(apply(s, ex([0, 2])))).toEqual([[0, 1], [2, 3]])
    expect(groupBySg(apply(s, ex([0, 1])))).toEqual([[0, 1, 2]])
    expect(groupBySg(apply(s, ex([])))).toEqual([])
    expect(s.routines[0].ex.some(e => 'ss' in e)).toBe(false)
  })
  it('la marca en el último ejercicio no une nada', () => {
    expect(groupBySg(apply(fresh(), ex([3])))).toEqual([])
  })
  it('respeta la superserie del cliente, y deshace la que se queda con uno', () => {
    const s = fresh()
    apply(s, ex([]))
    for (const i of [2, 3]) s.routines[0].ex[i].sg = 'mia'
    expect(groupBySg(apply(s, ex([0])))).toEqual([[0, 1], [2, 3]])
    expect(groupBySg(apply(s, ex([1])))).toEqual([[1, 2]])
  })
  it('con tipo de sesión manda el circuito', () => {
    const list = apply(fresh(), ex([0]), { type: { mode: 'circuit', rounds: 3, gap: 15 } })
    expect(new Set(list.map(e => e.sg))).toEqual(new Set(['sg-aezio']))
  })
})

describe('barra y máquina', () => {
  it('10 kg en curl, predicador y press francés con barra; 20 en sentadilla, peso muerto y press', () => {
    const bar = re => EXDB.filter(e => e.eq === 'barbell' && re.test(e.n)).map(e => barWeightFor({}, e.id))
    for (const re of [/preacher curl/, /barbell curl/, /skull/, /lying triceps extension/]) expect(new Set(bar(re)), String(re)).toEqual(new Set([10]))
    for (const re of [/full squat/, /barbell deadlift/, /bench press/, /barbell bent over row/, /hack squat/, /jefferson/]) expect(new Set(bar(re)), String(re)).toEqual(new Set([20]))
    expect(barWeightFor({ unit: 'lb' }, CURL)).toBe(25)
    expect(barWeightFor({ barDefaults: { kg: { barbell: 15 } } }, CURL)).toBe(10)
    expect(barWeightFor({ barWeights: { [CURL]: 7.5 } }, CURL)).toBe(7.5)
    expect(usesSmallBar(DUMB)).toBe(false)
  })
  it('la máquina llega con su peso y se carga por los dos lados', () => {
    const s = fresh()
    apply(s, [{ id: PRESS, sets: 3, reps: 8, weight: 150, baseKg: 50 }])
    expect(baseWeightFor(s, PRESS)).toBe(50)
    expect(loadKindFor(s, PRESS)).toBe('pairs')
    expect(s.routines[0].ex[0]).toEqual({ id: PRESS, sets: 3, reps: 8, weight: 150 })
  })
  it('lo que ponga el cliente no se pisa; lo del entrenador se actualiza, también con un plan nuevo', () => {
    const s = fresh()
    apply(s, [{ id: PRESS, sets: 3, reps: 8, baseKg: 50 }])
    applyCoachPlan(s, parseCoachPlan({ ...raw([{ id: PRESS, sets: 3, reps: 8, baseKg: 47 }]), plan_id: 37, routines: [{ id: 'aezio-37-0', name: 'N', ex: [{ id: PRESS, sets: 3, reps: 8, baseKg: 47 }] }] }))
    expect(s.barWeights[PRESS]).toBe(47)
    s.barWeights[PRESS] = 60
    applyCoachPatch(s, { changes: [{ routine: 'aezio-37-0', id: PRESS, sets: 3, reps: 8, baseKg: 50 }] })
    expect(s.barWeights[PRESS]).toBe(60)
  })
  it('sin peso indicado no toca nada', () => {
    const s = fresh()
    apply(s, [{ id: PRESS, sets: 3, reps: 8 }, { id: BENCH, sets: 3, reps: 8, baseKg: -4 }])
    expect(s.barWeights).toBeUndefined()
    expect(s.loadKind).toBeUndefined()
  })
})

it('los ejercicios de estas pruebas existen', () => {
  for (const id of [BENCH, CURL, PRESS, TREADMILL, BIKE, DUMB, BAND]) expect(EXIDX[id], id).toBeTruthy()
})
