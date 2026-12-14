// @vitest-environment happy-dom
// lib/state-defaults.js: the profile defaults and the load that moved out of store/useStore.js
// unchanged (so the read-only Progress can load a profile without the store).
import { describe, expect, it } from 'vitest'
import { DEF, clone, normalizeState } from './state-defaults.js'
import { DEF as DEF_FROM_STORE, restoredStateFor } from '../store/useStore.js'
import { sanitizeAccent } from './accent.js'

describe('state-defaults', () => {
  it('is the very object the store still exports as DEF', () => {
    expect(DEF_FROM_STORE).toBe(DEF)
  })
  it('lays a saved copy over the defaults, with the accent made safe, like every load path of the store', () => {
    const saved = { unit: 'lb', accent: 'not a colour!', workouts: [{ id: 'a' }], extra: 1 }
    const mine = normalizeState(saved)
    expect(mine).toEqual(sanitizeAccent(Object.assign(clone(DEF), saved)))
    // and it is what the store's own pull builds
    expect(restoredStateFor({ workouts: [] }, { ...saved, _ts: 5 })).toEqual(normalizeState({ ...saved, _ts: 5 }))
  })
  it('never shares the defaults\' own arrays with a loaded copy', () => {
    const a = normalizeState({})
    a.routines.push('x'); a.week.mon = ['x']
    expect(DEF.routines).toEqual([])
    expect(DEF.week).toEqual({})
    expect(normalizeState({}).routines).toEqual([])
  })
})
