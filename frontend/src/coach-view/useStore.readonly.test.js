// @vitest-environment happy-dom
// The read-only stand-ins for the profile store and the interface store.
import { describe, expect, it, vi } from 'vitest'
import { readonlyState, useStore, loadReadonlyProfile } from '../store/useStore.readonly.js'
import { useUI } from '../store/useUI.readonly.js'
import { DEF, normalizeState } from '../lib/state-defaults.js'
import { EXIDX } from '../lib/exercises.js'
import { fixtureState, modulesOff } from './coach-fixture.test-util.js'

describe('read-only profile store', () => {
  it('loads the profile the way the app loads a saved copy: over the defaults', () => {
    const S = readonlyState({ unit: 'lb', workouts: [{ id: 'w1', entries: [] }] })
    expect(S.unit).toBe('lb')
    expect(S.workouts).toHaveLength(1)
    // a key the document lacks comes from the defaults
    expect(S.restSec).toBe(DEF.restSec)
    expect(S.routines).toEqual([])
    // the accent is made safe like any loaded copy (an unusable one falls back)
    expect(readonlyState({ accent: 'url(javascript:1)' }).accent).toBe(normalizeState({ accent: 'url(javascript:1)' }).accent)
  })
  it('puts every module on, also the ones the client switched off', () => {
    expect(readonlyState(fixtureState({ modules: modulesOff() })).modules).toEqual({})
  })
  it('registers the client\'s own exercises, so their names and muscles resolve', () => {
    readonlyState({ customEx: [{ id: 'custom-x1', n: 'Mi ejercicio', bp: 'chest', tg: 'pectorals', eq: 'cable', sm: [] }] })
    expect(EXIDX['custom-x1']?.n).toBe('Mi ejercicio')
    expect(EXIDX['custom-x1'].custom).toBe(true)
  })
  it('survives a document that is not a profile', () => {
    for (const junk of [null, undefined, 'x', 7, [], {}]) expect(readonlyState(junk).workouts).toEqual([])
  })
  it('never writes: update() leaves the profile as it is', () => {
    loadReadonlyProfile(fixtureState())
    const before = useStore.getState().S
    const json = JSON.stringify(before)
    useStore.getState().update(s => { s.workouts = []; s.unit = 'lb' })
    expect(useStore.getState().S).toBe(before)
    expect(JSON.stringify(useStore.getState().S)).toBe(json)
  })
  it('has what the screens read: S, user, config, tourSandbox', () => {
    const st = useStore.getState()
    expect(st).toMatchObject({ user: null, config: null, tourSandbox: false })
    expect(typeof st.update).toBe('function')
  })
  it('touches no storage when it loads and when it is used', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem')
    const set = vi.spyOn(Storage.prototype, 'setItem')
    loadReadonlyProfile(fixtureState())
    useStore.getState().update(() => {})
    expect(spy).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('read-only interface store', () => {
  it('opens and closes the sheets the pickers use', () => {
    const h = useUI.getState().openSheet(() => null)
    expect(useUI.getState().sheets).toHaveLength(1)
    h.lock(true)
    expect(useUI.getState().sheets[0].locked).toBe(true)
    h.close()
    expect(useUI.getState().sheets).toHaveLength(0)
    useUI.getState().openSheet(() => null); useUI.getState().openSheet(() => null)
    useUI.getState().closeAll()
    expect(useUI.getState().sheets).toHaveLength(0)
    expect(() => useUI.getState().toast('x')).not.toThrow()
  })
})
