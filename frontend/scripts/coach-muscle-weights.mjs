// Fase390: the muscle model of the app as plain data, for the trainer's panel (Aezio, aezio.website).
//
// The panel's "Plan coverage per muscle" card has to show the very same numbers as Progress >
// Muscles > Sets > Planned (muscles.js loadOfWeeklyPlan). PHP does not re-implement the muscle
// model: this file asks the app's own functions (musclesOf, canonicalMuscle, targetOf) and writes
// the answers to muscle-weights.json, next to the read-only build. PHP only adds up.
//
// What goes in the file:
//   muscles          every muscle a load can name, in MUSCLES order, with its Spanish name and its
//                    default range (or null: a muscle with no range)
//   exercises        catalogue id -> index into `profiles` (musclesOf of the catalogue entry; the
//                    ids of the female drawings too)
//   profiles         the distinct { muscle: weight } maps of the catalogue
//   names            a muscle spelling (lowercase) -> what musclesOf makes of it as a primary (p) and
//                    as a supporting muscle (s); pl/sl when an exercise from before the 1.4.5 split
//                    (no `mv: 2`) reads it differently ("upper back" is lats + upper back there)
//   bodyparts        body part -> fallback weights when no muscle of an exercise is recognised
//   generic, legacy_split, legacy_target, secondary, target_max   the rules around them
//
// Everything is derived by calling the app's functions on small synthetic objects, never copied by
// hand. Only the spellings (ALIAS keys) are read from muscles.js as text, because that table is not
// exported; the build fails loudly if the file stops looking as expected.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = resolve(here, '../src')

const round2 = n => Math.round(n * 100) / 100
const sortKeys = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))

export async function buildMuscleWeights({ version = '', commit = '' } = {}) {
  // The lib/ modules read localStorage when they load; this process has none and must not write any.
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} }, configurable: true, writable: true,
  })
  try {
    const url = rel => new URL('file://' + resolve(srcDir, rel)).href
    const M = await import(url('lib/muscles.js'))
    const T = await import(url('lib/muscle-targets.js'))
    const X = await import(url('lib/exercises.js'))
    const D = await import(url('lib/exercises-data.js'))
    const es = (await import(url('locales/es.js'))).default

    // 1. Spellings: the dataset's own, the muscles, the generic ones and every ALIAS key.
    const source = readFileSync(resolve(srcDir, 'lib/muscles.js'), 'utf8')
    const block = source.match(/const ALIAS = \{([\s\S]*?)\n\}/)
    if (!block) throw new Error('muscle-weights: muscles.js ya no contiene «const ALIAS = {…}»')
    const aliasKeys = [...block[1].matchAll(/(?:^|[\s,{])(?:'([^']+)'|([A-Za-z_][\w-]*))\s*:/g)].map(m => m[1] ?? m[2])
    if (aliasKeys.length < 40 || !aliasKeys.includes('pectorals') || !aliasKeys.includes('quads')) {
      throw new Error('muscle-weights: la tabla ALIAS no se ha leído bien (' + aliasKeys.length + ' claves)')
    }
    const spellings = new Set([...aliasKeys, ...M.MUSCLES, ...Object.keys(M.GENERIC), 'cardiovascular system'])
    for (const e of D.EXDB) {
      for (const v of [e.tg, e.mg, ...(Array.isArray(e.sm) ? e.sm : [e.sm])]) if (v) spellings.add(v)
    }
    for (const v of Object.values(X.EXIDX)) for (const s of X.smOf(v)) if (s) spellings.add(s)

    const names = {}
    for (const raw of [...spellings].sort()) {
      const name = String(raw).toLowerCase().trim()
      if (!name || names[name]) continue
      // mv 2 = current model; no mv = saved before the split (isLegacy in muscles.js).
      const p = M.musclesOf({ mv: M.MUSCLE_MODEL, tg: name })
      const s = M.musclesOf({ mv: M.MUSCLE_MODEL, mg: name })
      const pl = M.musclesOf({ tg: name })
      const sl = M.musclesOf({ mg: name })
      if (!Object.keys(p).length && !Object.keys(s).length && !Object.keys(pl).length && !Object.keys(sl).length) continue
      const row = { p: sortKeys(p), s: sortKeys(s) }
      if (!same(p, pl)) row.pl = sortKeys(pl)
      if (!same(s, sl)) row.sl = sortKeys(sl)
      names[name] = row
    }

    // 2. Body parts (fallback when nothing is recognised).
    const bodyparts = {}
    for (const bp of X.BODYPARTS) {
      const w = M.musclesOf({ mv: M.MUSCLE_MODEL, bp })
      if (Object.keys(w).length) bodyparts[bp] = sortKeys(w)
    }
    // BY_BODYPART names its keys in the source: every one must have been found among the catalogue's body parts.
    const bpBlock = source.match(/const BY_BODYPART = \{([\s\S]*?)\n\}/)
    if (!bpBlock) throw new Error('muscle-weights: muscles.js ya no contiene «const BY_BODYPART = {…}»')
    const bpKeys = [...bpBlock[1].matchAll(/(?:^|[\s,{])(?:'([^']+)'|([A-Za-z_][\w-]*))\s*:\s*\{/g)].map(m => m[1] ?? m[2])
    for (const k of bpKeys) {
      if (k === 'cardio') continue   // {} on purpose: no main muscle
      if (!bodyparts[k]) throw new Error('muscle-weights: la parte del cuerpo «' + k + '» no está en el catálogo')
    }

    // 3. Rules around the weights, found by asking.
    const generic = {}
    for (const g of Object.keys(M.GENERIC)) generic[g] = sortKeys(M.musclesOf({ mv: M.MUSCLE_MODEL, muscleWeights: { [g]: 1 } }))
    const legacySplit = {}
    for (const k of M.MUSCLES) {
      const w = M.musclesOf({ muscleWeights: { [k]: 1 } })
      const heads = Object.keys(w).sort()
      if (heads.length !== 1 || heads[0] !== k) legacySplit[k] = heads
    }
    const legacyTarget = {}
    for (const slug of T.TARGET_MUSCLES) {
      for (const k of [...M.MUSCLES, ...Object.keys(M.GENERIC)]) {
        if (k === slug) continue
        const r = T.targetOf({ muscleTargets: { [k]: [1, 2] } }, slug)
        if (r && r[0] === 1 && r[1] === 2) legacyTarget[slug] = k
      }
    }

    // 4. The catalogue.
    const profiles = []
    const index = new Map()
    const exercises = {}
    const profileOf = id => {
      const w = sortKeys(M.musclesOf(X.EXIDX[id]))
      const key = JSON.stringify(w)
      if (!index.has(key)) { index.set(key, profiles.length); profiles.push(w) }
      return index.get(key)
    }
    for (const e of D.EXDB) exercises[e.id] = profileOf(e.id)
    for (const [alias, to] of Object.entries(D.EXALIAS || {})) if (X.EXIDX[to]) exercises[alias] = profileOf(to)

    // 5. Muscles, with their Spanish name and default range.
    const spanish = key => es[key] || null
    const slugs = [...M.MUSCLES, 'cardiovascular system']
    const muscles = slugs.map(slug => {
      const en = M.MUSCLE_NAME[slug] || slug
      const name = spanish(en)
      if (!name && slug !== 'cardiovascular system') throw new Error('muscle-weights: sin nombre en castellano para «' + en + '»')
      return { slug, name_en: en, name: name || 'sistema cardiovascular', range: T.DEFAULT_TARGETS[slug] ? [...T.DEFAULT_TARGETS[slug]] : null }
    })

    // The exercise weights must come out of musclesOf the same way when asked again (guards against a stale cache).
    for (const e of D.EXDB.slice(0, 50)) {
      if (!same(profiles[exercises[e.id]], M.musclesOf(X.EXIDX[e.id]))) throw new Error('muscle-weights: perfil incoherente para ' + e.id)
    }

    return {
      format: 1,
      version,
      commit,
      secondary: round2(Number(Object.values(names.biceps?.s || {})[0] ?? 0.4)),
      target_max: T.TARGET_MAX,
      legacy_target: sortKeys(legacyTarget),
      muscles,
      generic,
      legacy_split: legacySplit,
      names,
      bodyparts: sortKeys(bodyparts),
      profiles,
      exercises,
    }
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else delete globalThis.localStorage
  }
}
