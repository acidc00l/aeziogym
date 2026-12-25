import { describe, it, expect } from 'vitest'
import { parseCoachPlan, applyCoachPlan, applyCoachPatch } from './coach-import.js'
import { EXIDX } from './exercises.js'
import { convertWeight } from './units.js'

// Fase 252: último al fallo, back-off (con su paso), sustitutos y propiedad de las claves del entrenador.
const raw = (ex, extra = {}) => ({ opengym_plan: 1, plan_id: 36, name: 'Plan', week: {}, customEx: [], skipped: [], routines: [{ id: 'aezio-36-0', name: 'Día 1', ex }], ...extra })
const plan = (ex, extra, unit = 'kg') => parseCoachPlan(raw(ex, extra), unit)
const exOf = (ex, extra, unit) => plan(ex, extra, unit).routines[0].ex
const fresh = (unit = 'kg') => ({ routines: [], week: {}, dayPlan: {}, workouts: [], unit })
const sorted = m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]))
const cardio = Object.values(EXIDX).find(e => e.bp === 'cardio').id

describe('claves nuevas al importar un plan', () => {
  it('acepta lastToFailure, backoff, inc y subs en series con repeticiones', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, weight: 80, lastToFailure: true, backoff: true, inc: 2.5, subs: ['1301', '0596'] }])
    expect(e).toEqual({ id: '1299', sets: 3, reps: 8, weight: 80, lastToFailure: true, backoff: true, inc: 2.5, subs: ['1301', '0596'] })
  })

  it('lo que no es true se ignora', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, lastToFailure: 'si', backoff: 1, inc: '2.5' }])
    expect(e).toEqual({ id: '1299', sets: 3, reps: 8 })
    const [f] = exOf([{ id: '1299', sets: 3, reps: 8, lastToFailure: false, backoff: false }])
    expect(f).toEqual({ id: '1299', sets: 3, reps: 8 })
  })

  it('inc solo vale entre 0 (sin incluir) y 50', () => {
    for (const inc of [0, -2, 50.5, 1000, NaN, null]) expect(exOf([{ id: '1299', sets: 3, reps: 8, inc }])[0].inc).toBeUndefined()
    expect(exOf([{ id: '1299', sets: 3, reps: 8, inc: 50 }])[0].inc).toBe(50)
    expect(exOf([{ id: '1299', sets: 3, reps: 8, inc: 0.5 }])[0].inc).toBe(0.5)
  })

  it('en cardio se ignoran lastToFailure, backoff e inc, pero subs sí vale', () => {
    const [c] = exOf([{ id: cardio, sets: 1, mode: 'time', sec: 600, lastToFailure: true, backoff: true, inc: 2, subs: ['1299'] }])
    expect(c).toEqual({ id: cardio, sets: 1, min: 10, subs: ['1299'] })
  })

  it('en series por tiempo vale lastToFailure, pero no backoff ni inc', () => {
    const [t] = exOf([{ id: '1299', sets: 3, mode: 'time', sec: 40, lastToFailure: true, backoff: true, inc: 5 }])
    expect(t).toEqual({ id: '1299', sets: 3, mode: 'time', sec: 40, lastToFailure: true })
  })

  it('con rest-pause del entrenador se ignora el back-off', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 6, backoff: true, inc: 2.5, intensifier: { type: 'restpause', restSec: 30 } }])
    expect(e.backoff).toBeUndefined()
    expect(e.intensifier.type).toBe('restpause')
    const [d] = exOf([{ id: '1299', sets: 3, reps: 6, backoff: true, intensifier: { type: 'dropset' } }])
    expect(d.backoff).toBe(true)
  })

  it('subs: descarta lo inválido sin romper el plan', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, subs: ['1301', '1301', '1299', 'noexiste', 7, null, '', '0596'] }])
    expect(e.subs).toEqual(['1301', '0596'])
    expect(exOf([{ id: '1299', sets: 3, reps: 8, subs: 'x' }])[0].subs).toBeUndefined()
    expect(exOf([{ id: '1299', sets: 3, reps: 8, subs: [] }])[0].subs).toBeUndefined()
    expect(exOf([{ id: '1299', sets: 3, reps: 8, subs: ['noexiste'] }])[0].subs).toBeUndefined()
  })

  it('subs: máximo 5, sin el propio ejercicio', () => {
    const ids = Object.keys(EXIDX).filter(id => id !== '1299').slice(0, 9)
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, subs: ['1299', ...ids] }])
    expect(e.subs.length).toBe(5)
    expect(e.subs).not.toContain('1299')
  })

  it('subCfg del entrenador: la pauta de un sustituto de la lista (fase 605)', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, subs: ['1301'], subCfg: { 1301: { sets: 9 }, '0596': { sets: 3 } } }])
    expect(e.subCfg).toEqual({ 1301: { sets: 9, reps: 10 } })
  })
})

describe('unidad de inc (lb)', () => {
  it('con la app en lb el paso se convierte como el peso', () => {
    const [e] = exOf([{ id: '1299', sets: 3, reps: 8, weight: 100, backoff: true, inc: 2.5 }], {}, 'lb')
    expect(e.inc).toBe(5)
    expect(e.weight).toBeGreaterThan(220)
    const [f] = exOf([{ id: '1299', sets: 3, reps: 8, weight: 100, backoff: true, inc: 2 }], {}, 'lb')
    expect(f.inc).toBeCloseTo(4.41, 2)
  })

  it('con la app en kg no cambia', () => {
    expect(exOf([{ id: '1299', sets: 3, reps: 8, inc: 2 }], {}, 'kg')[0].inc).toBe(2)
  })

  it('el límite de 50 es en kg, también con la app en lb', () => {
    expect(exOf([{ id: '1299', sets: 3, reps: 8, inc: 50 }], {}, 'lb')[0].inc).toBeCloseTo(110.23, 2)
    expect(exOf([{ id: '1299', sets: 3, reps: 8, inc: 51 }], {}, 'lb')[0].inc).toBeUndefined()
  })

  it('un patch en lb convierte el paso a lb', () => {
    const s = fresh('lb')
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }], {}, 'lb'))
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 3, reps: 8, backoff: true, inc: 2.5 }] })
    expect(s.routines[0].ex[0].inc).toBe(5)
  })
})

describe('propiedad de las claves en reenvíos', () => {
  const first = () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, lastToFailure: true, backoff: true, inc: 2.5, subs: ['1301'], restSec: 90 }]))
    return s
  }

  it('guarda src.coachKeys con las claves que mandó el entrenador', () => {
    const s = first()
    expect(sorted(s.routines[0].src.coachKeys)).toEqual(sorted({ 1299: ['sets', 'reps', 'restSec', 'lastToFailure', 'backoff', 'inc', 'subs'] }))
  })

  it('un reenvío sin esas claves quita las que mandó el entrenador', () => {
    const s = first()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 3, reps: 8 })
    expect(s.routines[0].src.coachKeys).toEqual({ 1299: ['sets', 'reps'] })
  })

  it('conserva lo que el cliente puso por su cuenta (sustitutos, último al fallo, back-off, paso)', () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    Object.assign(s.routines[0].ex[0], { lastToFailure: true, backoff: true, inc: 5, subs: ['0596'], subCfg: { '0596': { sets: 2 } }, restSec: 60 })
    applyCoachPlan(s, plan([{ id: '1299', sets: 4, reps: 6 }]))
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 4, reps: 6, lastToFailure: true, backoff: true, inc: 5, subs: ['0596'], subCfg: { '0596': { sets: 2 } }, restSec: 60 })
  })

  it('lo que manda el entrenador gana al valor del cliente, y subCfg solo queda para sustitutos que siguen', () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    Object.assign(s.routines[0].ex[0], { inc: 5, subs: ['0596', '1301'], subCfg: { '0596': { sets: 2 }, '1301': { sets: 3 } } })
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, inc: 2, subs: ['1301'] }]))
    const e = s.routines[0].ex[0]
    expect(e.inc).toBe(2)
    expect(e.subs).toEqual(['1301'])
    expect(e.subCfg).toEqual({ '1301': { sets: 3 } })
  })

  it('si el entrenador retira sus sustitutos, también se va el subCfg', () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, subs: ['1301'] }]))
    s.routines[0].ex[0].subCfg = { 1301: { sets: 2 } }
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    expect(s.routines[0].ex[0].subs).toBeUndefined()
    expect(s.routines[0].ex[0].subCfg).toBeUndefined()
  })

  it('un ejercicio que el entrenador añade después no pisa lo del cliente que ya tenía en otro', () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, restSec: 90 }]))
    s.routines[0].ex.push({ id: '1301', sets: 2, reps: 10, subs: ['0596'], restSec: 45 })
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, restSec: 90 }, { id: '1301', sets: 3, reps: 10 }]))
    expect(s.routines[0].ex[1]).toEqual({ id: '1301', sets: 3, reps: 10, subs: ['0596'], restSec: 45 })
  })

  it('el cliente puede quitar su ajuste y el reenvío no lo devuelve si el entrenador no lo manda', () => {
    const s = first()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, subs: ['1301'] }]))
    s.routines[0].ex[0].subs = ['0596']
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, subs: ['1301'] }]))
    expect(s.routines[0].ex[0].subs).toEqual(['1301'])
  })
})

describe('rutinas aplicadas antes de la fase 252 (sin src.coachKeys)', () => {
  const old = () => {
    const s = fresh()
    s.routines.push({ id: 'aezio-36-0', name: 'Día 1', emoji: 'x', src: { plan: 36, sig: '[]' }, ex: [
      { id: '1299', sets: 3, reps: 8, restSec: 90, tempo: '3-0-1-0', warmup: 'auto', note: 'Hola', lastToFailure: true, backoff: true, inc: 5, subs: ['0596'] }
    ] })
    return s
  }

  it('se quitan las claves de la fase 239 si no llegan y las cuatro nuevas se conservan', () => {
    const s = old()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 3, reps: 8, lastToFailure: true, backoff: true, inc: 5, subs: ['0596'] })
    // tras ese primer reenvío ya hay coachKeys
    expect(s.routines[0].src.coachKeys).toEqual({ 1299: ['sets', 'reps'] })
  })

  it('las nuevas que sí llegan se aplican y pasan a ser del entrenador', () => {
    const s = old()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, lastToFailure: true, subs: ['1301'] }]))
    expect(s.routines[0].ex[0].subs).toEqual(['1301'])
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8 }]))
    expect(s.routines[0].ex[0].subs).toBeUndefined()
    expect(s.routines[0].ex[0].lastToFailure).toBeUndefined()
    expect(s.routines[0].ex[0].backoff).toBe(true)
    expect(s.routines[0].ex[0].inc).toBe(5)
  })
})

describe('ajustes (patch)', () => {
  const withPlan = () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, restSec: 90, lastToFailure: true, backoff: true, inc: 2.5, subs: ['1301'] }, { id: '1301', sets: 3, reps: 10, note: 'Otro' }]))
    s.routines[0].ex[0].tempo = '3-0-1-0'   // del cliente
    return s
  }

  it('aplica las claves nuevas y guarda coachKeys solo de ese ejercicio', () => {
    const s = withPlan()
    const n = applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 4, reps: 6, backoff: true, inc: 5, subs: ['0596', 'noexiste'] }] })
    expect(n).toBe(1)
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 4, reps: 6, backoff: true, inc: 5, subs: ['0596'], tempo: '3-0-1-0' })
    expect(sorted(s.routines[0].src.coachKeys)).toEqual(sorted({ 1299: ['sets', 'reps', 'backoff', 'inc', 'subs'], 1301: ['sets', 'reps', 'note'] }))
  })

  it('un patch que no trae las claves quita las del entrenador de ese ejercicio y respeta las del cliente y las de otros ejercicios', () => {
    const s = withPlan()
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 4, reps: 6 }] })
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 4, reps: 6, tempo: '3-0-1-0' })
    expect(s.routines[0].ex[1]).toEqual({ id: '1301', sets: 3, reps: 10, note: 'Otro' })
  })

  it('no quita lo que el cliente puso por su cuenta', () => {
    const s = withPlan()
    s.routines[0].ex[1].subs = ['0596']
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1301', sets: 4, reps: 10 }] })
    expect(s.routines[0].ex[1]).toEqual({ id: '1301', sets: 4, reps: 10, subs: ['0596'] })
  })

  it('en una rutina sin coachKeys (anterior a la fase 252) se comporta como la fase 239', () => {
    const s = fresh()
    s.routines.push({ id: 'aezio-36-0', name: 'Día 1', emoji: 'x', src: { plan: 36, sig: '[]' }, ex: [
      { id: '1299', sets: 3, reps: 8, restSec: 90, note: 'Hola', subs: ['0596'], lastToFailure: true },
      { id: '1301', sets: 3, reps: 10, restSec: 60 }
    ] })
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 4, reps: 8 }] })
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 4, reps: 8, subs: ['0596'], lastToFailure: true })
    expect(s.routines[0].src.coachKeys).toEqual({ 1299: ['sets', 'reps'], 1301: ['restSec'] })
  })

  it('un patch con valores inválidos los ignora', () => {
    const s = withPlan()
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 3, reps: 8, lastToFailure: 'si', backoff: 'si', inc: 999, subs: 'x' }] })
    expect(s.routines[0].ex[0]).toEqual({ id: '1299', sets: 3, reps: 8, tempo: '3-0-1-0' })
  })
})

describe('coachWeight e inc', () => {
  it('con coachWeight, inc no mueve el peso: solo existe para el back-off', () => {
    const s = fresh()
    applyCoachPlan(s, plan([{ id: '1299', sets: 3, reps: 8, weight: 80, backoff: true, inc: 5 }], { coach_weight: true }))
    expect(s.routines[0].src.coachWeight).toBe(true)
    expect(s.routines[0].ex[0]).toMatchObject({ weight: 80, backoff: true, inc: 5 })
  })
})

// Fase 282: el peso de un ajuste de pauta llega en kg y se guarda en la unidad del perfil, igual que el de un plan.
describe('peso de un ajuste de pauta (patch)', () => {
  const patched = (unit, change, base = { id: '1299', sets: 3, reps: 8 }) => {
    const s = fresh(unit)
    applyCoachPlan(s, plan([base], {}, unit))
    applyCoachPatch(s, { changes: [{ routine: 'aezio-36-0', id: '1299', sets: 3, reps: 8, ...change }] })
    return s.routines[0].ex[0]
  }

  it('perfil en lb: 60 kg se guardan como 132,5 lb', () => {
    expect(convertWeight(60, 'kg', 'lb')).toBe(132.5)
    expect(patched('lb', { weight: 60 }).weight).toBe(132.5)
  })

  it('perfil en kg: 60 se queda en 60', () => {
    expect(patched('kg', { weight: 60 }).weight).toBe(60)
  })

  it('sin peso o con peso 0 no se inventa uno (y se quita el que hubiera mandado antes el entrenador)', () => {
    for (const unit of ['kg', 'lb']) {
      for (const weight of [undefined, 0, null, -5, 'x']) expect(patched(unit, { weight }).weight).toBeUndefined()
      expect(patched(unit, { weight: 0 }, { id: '1299', sets: 3, reps: 8, weight: 80 }).weight).toBeUndefined()
    }
  })

  it('un patch y un plan completo con el mismo peso dan el mismo número en lb', () => {
    for (const w of [20, 42.5, 60, 100, 137.3]) {
      const fromPlan = exOf([{ id: '1299', sets: 3, reps: 8, weight: w }], {}, 'lb')[0].weight
      expect(patched('lb', { weight: w }).weight).toBe(fromPlan)
    }
  })

  it('en series por tiempo con peso también se convierte', () => {
    const e = patched('lb', { mode: 'time', sec: 40, weight: 20 }, { id: '1299', sets: 3, mode: 'time', sec: 40 })
    expect(e.weight).toBe(convertWeight(20, 'kg', 'lb'))
  })

  it('el paso del back-off sigue convirtiéndose igual junto al peso', () => {
    const e = patched('lb', { weight: 60, backoff: true, inc: 2.5 })
    expect(e).toMatchObject({ weight: 132.5, backoff: true, inc: 5 })
    expect(patched('kg', { weight: 60, backoff: true, inc: 2.5 })).toMatchObject({ weight: 60, inc: 2.5 })
  })
})
