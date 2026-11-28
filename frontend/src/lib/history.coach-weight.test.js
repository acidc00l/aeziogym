import { describe, expect, it } from 'vitest'
import { buildSets } from './history.js'
import { setKnownBands } from './bands.js'

// Fase 239: en una rutina de plan del entrenador con el peso fijado por él (src.coachWeight),
// la pirámide sin peso por serie usa el del plan y las bandas no suben solas.
const LIFT = '0025'
const BAND_EX = '0005'
const BANDS = [
  { id: 'y', name: 'Yellow', color: '#f2c94c', kg: 5 },
  { id: 'r', name: 'Red', color: '#eb5757', kg: 10 }
]
const rtn = coach => ({ id: 'aezio-9-0', name: 'D', ex: [], src: { plan: 9, sig: 'x', ...(coach ? { coachWeight: true } : {}) } })
const withHistory = (coach, entry) => ({ bands: BANDS, routines: [rtn(coach)], workouts: [{ id: 'w1', d: '2026-11-01', entries: [{ id: entry.id, rid: 'aezio-9-0', sets: entry.sets }] }] })

describe('pirámide con el peso del entrenador', () => {
  const cfg = { id: LIFT, mode: 'reps', sets: 3, reps: 12, weight: 60, pyramid: [12, 8, 6] }
  const last = [{ w: 50, r: 12, done: true }, { w: 55, r: 8, done: true }, { w: 57.5, r: 6, done: true }]
  it('con coachWeight usa el peso del plan', () => {
    const rows = buildSets(withHistory(true, { id: LIFT, sets: last }), cfg, { rid: 'aezio-9-0' })
    expect(rows.map(r => r.w)).toEqual([60, 60, 60])
  })
  it('sin coachWeight sigue la última vez, como antes', () => {
    const rows = buildSets(withHistory(false, { id: LIFT, sets: last }), cfg, { rid: 'aezio-9-0' })
    expect(rows.map(r => r.w)).toEqual([50, 55, 57.5])
  })
  it('el peso por serie del plan sigue mandando', () => {
    const rows = buildSets(withHistory(true, { id: LIFT, sets: last }), { ...cfg, pyramidWeight: [40, 50, 60] }, { rid: 'aezio-9-0' })
    expect(rows.map(r => r.w)).toEqual([40, 50, 60])
  })
})

describe('bandas con el peso del entrenador', () => {
  const cfg = { id: BAND_EX, sets: 2, reps: 12, weight: 0, mode: 'reps', repsMin: 8, repsMax: 12 }
  const top = [{ w: 0, r: 12, bands: ['y'], done: true }, { w: 0, r: 13, bands: ['y'], done: true }]
  it('con coachWeight no suben solas y las repeticiones no se reinician', () => {
    setKnownBands(BANDS)
    const rows = buildSets(withHistory(true, { id: BAND_EX, sets: top }), cfg, { rid: 'aezio-9-0' })
    expect(rows.map(r => r.bands)).toEqual([['y'], ['y']])
    expect(rows.map(r => r.r)).not.toEqual([8, 8])
  })
  it('sin coachWeight suben como antes', () => {
    setKnownBands(BANDS)
    const rows = buildSets(withHistory(false, { id: BAND_EX, sets: top }), cfg, { rid: 'aezio-9-0' })
    expect(rows.map(r => r.bands)).toEqual([['r'], ['r']])
    expect(rows.map(r => r.r)).toEqual([8, 8])
  })
})
