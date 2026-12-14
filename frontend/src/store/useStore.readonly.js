// The profile store of the read-only Progress build (src/coach-progress.jsx, vite.coach.config.js),
// which stands in for store/useStore.js there. The real store reads and writes localStorage, mirrors
// to a phone's files and syncs with the server as soon as it is imported; this one holds one profile
// document that the page hands it and never writes anything anywhere: update() is a no-op, and
// nothing here touches storage, the network or a cookie.
//
// It has the shape the screens use: useStore(selector), useStore.getState() with S, user, config,
// tourSandbox and update(). The profile is loaded by the same function the app loads its saved
// copy with (lib/state-defaults.js normalizeState), so migrations and defaults are the app's own.
import { create } from 'zustand'
import { normalizeState } from '../lib/state-defaults.js'
import { healCustomEx, registerCustom } from '../lib/exercises.js'
import { registerExerciseAliases } from '../lib/exercise-aliases.js'

/**
 * The profile as the trainer's view runs on it: the document laid over the app's defaults, its
 * custom exercises registered (so their names and muscles resolve), and every module on.
 * The trainer sees all of the client's progress, also the parts the client switched off in
 * Settings → Modules; what the client kept out of progression stays out (countedS in Stats).
 */
export function readonlyState(raw) {
  const S = normalizeState(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})
  S.modules = {}
  S.customEx = healCustomEx(S.customEx)
  registerCustom(S.customEx)
  registerExerciseAliases(S.exAliases, S.exShownName)
  return S
}

export const useStore = create(() => ({
  S: readonlyState({}),
  user: null,
  config: null,
  ready: true,
  tourSandbox: false,
  // Nothing is ever written: the profile is shown, not edited.
  update() {},
}))

/** Puts a profile document into the store (the page's JSON, once, before the first render). */
export function loadReadonlyProfile(raw) {
  useStore.setState({ S: readonlyState(raw) })
}
