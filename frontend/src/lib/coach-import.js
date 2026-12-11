// Plan de un coach enviado desde Aezio. Usa el formato de plan-share.js, pero con IDs fijos por día:
// volver a enviar el plan actualiza sus rutinas en vez de duplicarlas. Nunca toca entrenos ni otras rutinas.
// Las rutinas que quedan son rutinas normales de AezioGym (sincronizan entre dispositivos como cualquiera);
// solo llevan además `src` ({ plan, sig }) para saber de qué plan vienen y si el cliente las ha cambiado.
// Contrato con la web: docs/AEZIOGYM.md, «Contrato Aezio ↔ AezioGym».
import { parsePlan } from './plan-share.js'
import { isCardio, beatsWeight, EXIDX, isCustomEx, canonicalExId } from './exercises.js'
import { POLICIES_FOR } from './progression.js'
import { bestWeightForEntry, NOTE_MAX } from './history.js'
import { normalizeTempo } from './tempo.js'
import { cleanOwnRow, MAX_OWN_WARMUPS } from './warmup-ramp.js'
import { insertChronological } from './backfill.js'
import { stampWorkout } from './sync-merge.js'
import { cleanCircuit, setCircuitAndSets } from './circuit.js'
import { DEFAULT_GLYPH } from './glyphs.js'
import { t } from './i18n.js'
import { REST, stopPass, saveRotation, chooseFixedWeek } from './rotation.js'
import { addWeighIn, removeWeighIn, readingsOf, dailyModeOf } from './weigh-ins.js'
import { convertBodyWeight, convertStep, convertWeight } from './units.js'
import { cleanBackups, cleanBackupConfigs } from './routine-backups.js'
import { normalizeMeasurementEntry, emptyMeasurement, MEASUREMENT_KEYS, DEFAULT_MEASUREMENT_KEYS } from './measurements.js'

const signature = ex => JSON.stringify(ex || [])

// Lo que el entrenador decide de cada ejercicio. Al reenviar un plan o un ajuste se sustituyen
// solo estas claves; lo demás (descanso, incremento, superserie…) es del cliente y se queda.
// Fase 239: descanso, tempo, intensificador, calentamiento y nota también son del entrenador. Si en un reenvío
// no llegan, se quitan. `warmupSets` (el contador antiguo) solo se quita cuando llega un calentamiento (applyCoachConfig).
// Fase 252: «último al fallo», back-off (con su paso `inc`) y sustitutos (`subs`) también los puede mandar el entrenador. Estas
// cuatro claves, y las de la fase 239, solo se quitan si el entrenador las había mandado antes (src.coachKeys); lo que el
// cliente puso por su cuenta se conserva. `subCfg` nunca lo manda el entrenador: es del cliente.
const COACH_CORE_KEYS = ['sets', 'reps', 'sec', 'min', 'mode', 'weight', 'repsMin', 'prog', 'setsMax']
// Fase 239: en rutinas aplicadas antes de guardar src.coachKeys se siguen quitando si no llegan.
const COACH_OPTION_KEYS_V239 = ['restSec', 'tempo', 'intensifier', 'warmup', 'warmupRows', 'note']
const COACH_OPTION_KEYS_V252 = ['lastToFailure', 'backoff', 'inc', 'subs']
// Fase 362: «por lado» (las repeticiones llegan ya como total de los dos lados) y «asistido» (el peso es ayuda:
// menos es más difícil). Como las de la fase 252, solo se quitan si las había mandado el entrenador.
const COACH_OPTION_KEYS_V362 = ['side', 'assisted']
const COACH_OPTION_KEYS = [...COACH_OPTION_KEYS_V239, ...COACH_OPTION_KEYS_V252, ...COACH_OPTION_KEYS_V362]
const COACH_KEYS = [...COACH_CORE_KEYS, ...COACH_OPTION_KEYS]
const INC_MAX = 50
const COACH_NOTE_MAX = Math.min(280, NOTE_MAX)

const clampInt = (v, lo, hi) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null
}

/**
 * Opciones del ejercicio que fija el entrenador (fase 239), con la forma que guarda la hoja del ejercicio.
 * Todo lo inválido se ignora. `reps` es el objetivo de repeticiones ya resuelto (para los valores por defecto
 * del rest-pause y del cluster, como al elegirlos en la hoja). `kind`: 'reps' | 'time' | 'cardio'.
 */
function coachOptions(o, kind, reps, own = {}) {
  const out = {}
  if (!o || typeof o !== 'object') return out
  const rest = clampInt(o.restSec, 5, 600)
  if (rest) out.restSec = rest
  if (typeof o.note === 'string' && o.note.trim()) out.note = o.note.trim().slice(0, COACH_NOTE_MAX)
  // Sustitutos (fase 252): los mismos filtros que al importar un plan (solo del catálogo, únicos, sin el propio ejercicio, hasta 5).
  const subs = cleanSubs(o.subs, own.id)
  if (subs.length) out.subs = subs
  if (kind === 'cardio') return out
  // Por lado: repeticiones o tiempo (un tiempo por lado es un tiempo en cada lado). Asistido: solo repeticiones.
  if (o.side === true) out.side = true
  if (kind === 'reps' && o.assisted === true) out.assisted = true
  if (o.lastToFailure === true) out.lastToFailure = true
  const w = o.warmup
  if (w && typeof w === 'object' && !Array.isArray(w)) {
    if (w.mode === 'none' || w.mode === 'auto') out.warmup = w.mode
    else if (w.mode === 'own' && Array.isArray(w.rows)) {
      const rows = w.rows.slice(0, MAX_OWN_WARMUPS)
        .map(r => (r && clampInt(r.pct, 5, 95) && clampInt(r.reps, 1, 30) ? cleanOwnRow({ wp: r.pct, r: r.reps }) : null))
        .filter(Boolean)
      if (rows.length) { out.warmup = 'own'; out.warmupRows = rows }
    }
  }
  if (kind !== 'reps') return out
  const tempo = normalizeTempo(o.tempo)
  if (tempo) out.tempo = tempo
  const x = o.intensifier
  if (x && typeof x === 'object') {
    const secs = clampInt(x.restSec, 5, 600)
    if (x.type === 'dropset') {
      out.intensifier = { type: 'dropset', count: clampInt(x.count, 1, 5) || 1, pct: clampInt(x.pct, 5, 90) || 20 }
    } else if (x.type === 'restpause') {
      out.intensifier = { type: 'restpause', totalReps: clampInt(x.totalReps, 1, 100) || reps || 8, restSec: secs || 30 }
    } else if (x.type === 'cluster') {
      out.intensifier = { type: 'cluster', size: clampInt(x.size, 1, 50) || Math.min(3, Math.max(1, Math.round((reps || 9) / 3))), restSec: secs || 20 }
    }
  }
  // Back-off (fase 252): solo series con repeticiones; con rest-pause del entrenador no tiene sentido (lib/backoff.js).
  // `inc` llega en kg (0-50) y `own.inc` es ese mismo valor ya pasado a la unidad de la app.
  if (kind === 'reps' && o.backoff === true && out.intensifier?.type !== 'restpause') out.backoff = true
  if (kind === 'reps' && typeof o.inc === 'number' && Number.isFinite(o.inc) && o.inc > 0 && o.inc <= INC_MAX) {
    const inc = Number(own.inc)
    if (inc > 0) out.inc = inc
  }
  return out
}

/** Sustitutos como los valida plan-share.js al importar: solo ids del catálogo (no propios del cliente). */
function cleanSubs(list, selfId) {
  if (!Array.isArray(list)) return []
  return cleanBackups(list.map(x => (typeof x === 'string' ? canonicalExId(x) : x)), selfId, id => !!EXIDX[id] && !isCustomEx(EXIDX[id]))
}

// Una progresión que mande Aezio solo vale si la app la ofrece para ese modo.
const validProg = (p, mode) => (typeof p === 'string' && (POLICIES_FOR[mode] || []).includes(p) ? p : null)

function toConfig(e) {
  const sets = Math.max(1, Math.min(20, Math.round(Number(e.sets)) || 3))
  const raw = e.coach
  if (isCardio(e.id)) return { id: e.id, sets, min: e.sec > 0 ? Math.max(1, Math.round(e.sec / 60)) : 20, ...coachOptions(raw, 'cardio', 0, e) }
  const weight = Number(e.weight) > 0 ? { weight: Number(e.weight) } : {}
  if (e.mode === 'time') {
    const prog = validProg(e.prog, 'time')
    return { id: e.id, sets, mode: 'time', sec: Math.max(1, Math.round(Number(e.sec)) || 45), ...weight, ...(prog ? { prog } : {}), ...coachOptions(raw, 'time', 0, e) }
  }
  // Con rango («8-10»), la doble va de repsMin a repsMax: reps es el tope, como en el editor.
  const min = Math.round(Number(e.repsMin))
  const max = Math.round(Number(e.repsMax))
  const range = min >= 1 && max > min && max <= 100
  const prog = validProg(e.prog, 'reps')
  const setsMax = Math.round(Number(e.setsMax))
  const reps = range ? max : Math.max(1, Math.round(Number(e.reps)) || 10)
  return {
    id: e.id, sets,
    reps,
    ...(range ? { repsMin: min } : {}),
    ...weight,
    ...(prog ? { prog } : {}),
    ...(setsMax >= sets && setsMax <= 20 ? { setsMax } : {}),
    ...coachOptions(raw, 'reps', reps, e)
  }
}

// Pone en `ex` la configuración del entrenador sin tocar el resto de claves del ejercicio.
// `before`: las claves que el entrenador mandó la vez anterior para este ejercicio (src.coachKeys), o null si la rutina se
// aplicó antes de la fase 252 y no las guardó: entonces se quitan las de la fase 239 y las cuatro nuevas no se tocan.
// Las claves base (series, repeticiones, peso…) se sustituyen siempre. Una opción solo se quita si era del entrenador y
// ahora no llega; si el cliente la puso por su cuenta, se queda. Devuelve las claves que ahora son del entrenador.
function applyCoachConfig(ex, next, before = null) {
  const owned = Array.isArray(before) ? before : COACH_OPTION_KEYS_V239
  for (const key of COACH_CORE_KEYS) delete ex[key]
  for (const key of COACH_OPTION_KEYS) if (owned.includes(key)) delete ex[key]
  // Un calentamiento del entrenador sustituye al contador antiguo de series de calentamiento.
  if (next.warmup) delete ex.warmupSets
  // El descanso del entrenador sustituye a «sin temporizador» del cliente.
  if (next.restSec) delete ex.restOff
  Object.assign(ex, next)
  // El `subCfg` es del cliente, pero solo vale para los sustitutos que siguen en la lista.
  if (ex.subCfg !== undefined && ('subs' in next || owned.includes('subs'))) {
    const cfg = cleanBackupConfigs(ex.subCfg, ex.subs || [])
    if (Object.keys(cfg).length) ex.subCfg = cfg
    else delete ex.subCfg
  }
  return Object.keys(next).filter(k => COACH_KEYS.includes(k))
}

const MAX_SEQUENCE = 28

// Id fijo del grupo que crea un `type` del entrenador (fase238): reenviar el plan no acumula grupos.
const COACH_GROUP = 'sg-aezio'
const GROUP_KEYS = ['sg', 'sgName', 'sgRest', 'sgCircuit', 'preType']

/**
 * Tipo de rutina que fija el entrenador (fase238): circuit, amrap, emom, intervals o runwalk. Se pasa por las mismas
 * funciones que usa la pantalla de la rutina (cleanCircuit recorta los valores a los límites de la app, con su valor
 * por defecto si no son números). Un modo que la app no conoce se ignora entero: la rutina se aplica como normal.
 */
function parseType(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const m = raw.mode
  if (m === 'runwalk') return cleanCircuit({ mode: 'intervals', program: 'runwalk', level: raw.level })
  if (m === 'circuit' || m === 'amrap' || m === 'emom' || m === 'intervals') {
    return cleanCircuit({ mode: m, rounds: raw.rounds, gap: raw.gap, cap: raw.cap, every: raw.every, count: raw.count, work: raw.work, rest: raw.rest })
  }
  return null
}

/**
 * Horario que fija el entrenador (fase237). Solo vale si es del formato acordado y refiere rutinas del propio plan;
 * si algo no cuadra se ignora entero (el plan se aplica igual, sin horario).
 */
function parseSchedule(raw, routineIds) {
  if (!raw || typeof raw !== 'object') return null
  const sig = typeof raw.sig === 'string' ? raw.sig.trim() : ''
  if (!sig || sig.length > 64) return null
  const have = new Set(routineIds)
  if (raw.mode === 'week') {
    const src = raw.days
    if (!src || typeof src !== 'object' || Array.isArray(src)) return null
    const days = {}
    for (const [k, ids] of Object.entries(src)) {
      if (!/^[0-6]$/.test(k) || !Array.isArray(ids) || !ids.length) return null
      if (!ids.every(id => typeof id === 'string' && have.has(id))) return null
      days[k] = [...new Set(ids)]
    }
    return Object.keys(days).length ? { mode: 'week', days, sig } : null
  }
  if (raw.mode === 'rotation') {
    const seq = raw.sequence
    if (!Array.isArray(seq) || !seq.length || seq.length > MAX_SEQUENCE) return null
    if (!seq.every(id => typeof id === 'string' && (id === REST || have.has(id)))) return null
    return seq.some(id => id !== REST) ? { mode: 'rotation', sequence: [...seq], sig } : null
  }
  return null
}

/**
 * Valida lo recibido de Aezio. Una rutina con un ID que no sea de ese plan no se acepta.
 * Los pesos del plan van en kg: con `unit` en lb se convierten al pasar.
 */
export function parseCoachPlan(raw, unit = 'kg') {
  const planId = Number(raw && raw.plan_id)
  if (!Number.isInteger(planId) || planId < 1) throw new Error(t('this isn’t an AezioGym plan file'))
  // parsePlan limpia a su manera el calentamiento, el intensificador y el descanso: el original va aparte (`coach`).
  const stash = e => (e && typeof e === 'object' ? { ...e, coach: { restSec: e.restSec, tempo: e.tempo, intensifier: e.intensifier, warmup: e.warmup, note: e.note, lastToFailure: e.lastToFailure, backoff: e.backoff, inc: e.inc, subs: e.subs, side: e.side, assisted: e.assisted } } : e)
  const withRaw = { ...raw, unit: 'kg', routines: Array.isArray(raw.routines) ? raw.routines.map(r => (r && Array.isArray(r.ex) ? { ...r, ex: r.ex.map(stash) } : r)) : raw.routines }
  const bundle = parsePlan(withRaw, unit)
  const routines = bundle.routines
    .filter(r => typeof r.id === 'string' && r.id.startsWith(`aezio-${planId}-`) && r.ex.length)
    .map(r => ({
      id: r.id,
      name: String(r.name || t('Routine')),
      ex: r.ex.map(toConfig),
      ...(validProg(r.prog, 'reps') ? { prog: r.prog } : {}),
      ...(parseType(r.type) ? { type: parseType(r.type) } : {}),
      ranges: r.ex.map(e => String(e.plan || ''))
    }))
  return {
    planId,
    schedule: parseSchedule(raw.schedule, routines.map(r => r.id)),
    coachWeight: raw.coach_weight === true,
    name: bundle.name,
    routines,
    skipped: (Array.isArray(raw.skipped) ? raw.skipped : []).map(String),
    dropped: bundle.dropped,
    exerciseCount: routines.reduce((n, r) => n + r.ex.length, 0)
  }
}

/** Qué pasará al confirmar. `changed`: la rutina ya no es la que se envió, y se sustituirá. */
export function coachPlanChanges(S, plan) {
  const mine = S.routines || []
  const incoming = new Set(plan.routines.map(r => r.id))
  const isChanged = r => !!r.src && r.src.sig !== signature(r.ex)
  return {
    routines: plan.routines.map(r => {
      const current = mine.find(x => x.id === r.id)
      return { id: r.id, isNew: !current, changed: !!current && isChanged(current) }
    }),
    removed: mine.filter(r => r.src && r.src.plan && !incoming.has(r.id)).map(r => r.name)
  }
}

/**
 * Pone el horario del entrenador (fase237) con las mismas funciones que usa la interfaz. Solo si su `sig` es nuevo:
 * con el mismo no se toca nada, porque el cliente pudo cambiarlo a propósito. Devuelve true si lo aplicó.
 */
function applyCoachSchedule(s, plan) {
  const sch = plan.schedule
  if (!sch || s.coachSchedule?.sig === sch.sig) return false
  const have = new Set(s.routines.map(r => r.id))
  if (sch.mode === 'rotation') {
    const seq = sch.sequence.filter(id => id === REST || have.has(id))
    if (!seq.some(id => id !== REST)) return false
    stopPass(s)
    s.rotation = null
    saveRotation(s, seq, plan.name || '')
    s.scheduleMode = 'rotation'
  } else {
    const days = {}
    for (const [d, ids] of Object.entries(sch.days)) {
      const kept = ids.filter(id => have.has(id))
      if (kept.length) days[d] = kept
    }
    if (!Object.keys(days).length) return false
    stopPass(s)
    chooseFixedWeek(s)
    s.week = days
  }
  s.coachSchedule = { plan_id: plan.planId, sig: sch.sig, mode: sch.mode, at: Date.now() }
  return true
}

/** Aplica el plan sobre el borrador `s` (dentro de store.update). Devuelve true si también puso el horario del entrenador. */
export function applyCoachPlan(s, plan) {
  const incoming = new Set(plan.routines.map(r => r.id))
  // Un plan nuevo sustituye a los anteriores de Aezio: si se quedaran, el cliente vería los días repetidos.
  // Las rutinas propias (sin `src`) y los entrenos hechos no se tocan.
  const gone = s.routines.filter(r => r.src && r.src.plan && !incoming.has(r.id)).map(r => r.id)
  s.routines = s.routines.filter(r => !gone.includes(r.id))
  for (const slots of [s.week, s.dayPlan]) {
    Object.keys(slots || {}).forEach(k => { if (gone.includes(slots[k])) delete slots[k] })
  }
  plan.routines.forEach(r => {
    const current = s.routines.find(x => x.id === r.id)
    // Un ejercicio que ya estaba conserva su configuración propia; solo cambia lo que manda el entrenador.
    const before = current ? [...current.ex] : []
    const prevKeys = current?.src?.coachKeys
    const coachKeys = {}
    const ex = r.ex.map(e => {
      const i = before.findIndex(x => x.id === e.id)
      const mine = i >= 0 ? before.splice(i, 1)[0] : null
      const out = mine ? { ...mine } : { ...e }
      // Sin src.coachKeys (rutina de antes de la fase 252) → null: comportamiento de la fase 239.
      const sent = mine ? applyCoachConfig(out, e, prevKeys ? prevKeys[e.id] || [] : null) : Object.keys(e).filter(k => COACH_KEYS.includes(k))
      coachKeys[e.id] = sent
      return out
    })
    // Tipo de rutina (fase238). Con `type`, manda el entrenador: todos los ejercicios en un grupo con el reloj,
    // también si el cliente había hecho sus propias superseries en esa rutina. Sin `type`, los grupos del cliente
    // no se tocan, salvo los que creó un `type` anterior del entrenador (src.coachType): esos se quitan.
    if (r.type) {
      for (const e of ex) { for (const k of GROUP_KEYS) delete e[k]; e.sg = COACH_GROUP }
      // Mismo nivel de correr/caminar que ya tenía: se conserva el avance (n) que haya hecho el cliente.
      const old = current?.src?.coachType && current.ex.find(e => e.sgCircuit)?.sgCircuit
      const keep = r.type.program === 'runwalk' && old && old.program === 'runwalk' && old.level === r.type.level
      setCircuitAndSets(ex, COACH_GROUP, keep ? { ...r.type, n: old.n } : r.type)
    } else if (current?.src?.coachType) {
      for (const e of ex) for (const k of GROUP_KEYS) delete e[k]
    }
    // El peso lo decide el entrenador: con `coachWeight` la app nunca lo cambia sola (progression.js)
    const src = { plan: plan.planId, sig: signature(ex), ...(plan.coachWeight ? { coachWeight: true } : {}), ...(r.type ? { coachType: true } : {}), coachKeys }
    if (current) {
      Object.assign(current, { name: r.name, ex, src })
      if (r.prog) current.prog = r.prog
    } else s.routines.push({ id: r.id, name: r.name, emoji: DEFAULT_GLYPH, ex, src, ...(r.prog ? { prog: r.prog } : {}) })
  })
  return applyCoachSchedule(s, plan)
}

/**
 * Tras terminar un entreno de un plan de Aezio: qué día toca ahora. Es el que lleva más tiempo
 * sin hacerse (los nunca hechos primero, en el orden del plan), igual que lo calcula la web.
 * Devuelve null si el entreno no era de un plan de Aezio.
 */
export function coachNextRoutine(S, workout) {
  const done = (S.routines || []).find(r => r.id === (workout && workout.routineId))
  if (!done || !done.src || !done.src.plan) return null
  const order = r => Number(String(r.id).split('-').pop()) || 0
  const days = S.routines.filter(r => r.src && r.src.plan === done.src.plan).sort((a, b) => order(a) - order(b))
  const last = {}
  for (const w of [...(S.workouts || []), workout]) {
    const at = w.end || w.start || 0
    if (w.routineId && at > (last[w.routineId] || 0)) last[w.routineId] = at
  }
  return days.reduce((best, r) => ((last[r.id] || 0) < (last[best.id] || 0) ? r : best), days[0])
}

/**
 * Ajuste de pautas enviado por el entrenador: cambia solo esos ejercicios en las rutinas del plan.
 * Lo que el cliente haya añadido o movido se queda como está. Devuelve cuántos ejercicios cambió.
 */
export function applyCoachPatch(s, patch) {
  let changed = 0
  for (const change of Array.isArray(patch && patch.changes) ? patch.changes : []) {
    const routine = (s.routines || []).find(r => r.id === change.routine && r.src)
    const ex = routine && routine.ex.find(e => e.id === change.id)
    if (!ex) continue
    const untouched = routine.src.sig === signature(routine.ex)
    // El paso del back-off llega en kg; en lb se pasa como el de un plan (convertStep), igual que parseCoachPlan.
    const unit = s.unit === 'lb' ? 'lb' : 'kg'
    const inc = typeof change.inc === 'number' ? convertStep(change.inc, 'kg', unit, 2) : undefined
    // El peso también llega en kg y se guarda en la unidad del perfil (también si el ejercicio tiene unidad propia, #657),
    // con la misma función y redondeo que un plan completo (parsePlan): el ajuste y el plan dan el mismo número.
    const weight = Number(change.weight) > 0 ? convertWeight(Number(change.weight), 'kg', unit) : change.weight
    const next = toConfig({ id: ex.id, sets: change.sets, reps: change.reps, repsMin: change.repsMin, repsMax: change.repsMax, sec: change.sec, mode: change.mode, weight, prog: change.prog, setsMax: change.setsMax, inc, coach: change })
    // Misma regla que el reenvío de un plan: solo se quita lo que el entrenador había mandado para este ejercicio.
    // Una rutina de antes de la fase 252 no guarda coachKeys: se parte de lo que cada ejercicio tiene ahora de la fase 239.
    const keys = routine.src.coachKeys || Object.fromEntries(routine.ex.map(x => [x.id, COACH_OPTION_KEYS_V239.filter(k => k in x)]))
    const sent = applyCoachConfig(ex, next, keys[ex.id] || [])
    routine.src.coachKeys = { ...keys, [ex.id]: sent }
    // Si la rutina seguía tal como la mandó el entrenador, sigue contando como «sin tocar por el cliente»
    if (untouched) routine.src.sig = signature(routine.ex)
    changed++
  }
  return changed
}

/**
 * El entrenador confirma (o rechaza) entrenos anotados después. Confirmado pasa al historial y cuenta
 * como cualquier otro (también el peso máximo de cada ejercicio); rechazado desaparece.
 */
export function applyCoachConfirm(s, item) {
  const out = { confirmed: 0, rejected: 0 }
  s.pendingWorkouts = Array.isArray(s.pendingWorkouts) ? s.pendingWorkouts : []
  for (const d of Array.isArray(item && item.decisions) ? item.decisions : []) {
    const i = s.pendingWorkouts.findIndex(w => w.id === d.id)
    if (i < 0) continue
    const [w] = s.pendingWorkouts.splice(i, 1)
    if (!d.ok) { out.rejected++; continue }
    delete w.pending
    w.confirmed = { by: String(item.coach || ''), at: Date.now() }
    s.exWeights = s.exWeights || {}
    for (const e of w.entries || []) {
      const mx = bestWeightForEntry(e)
      const cur = s.exWeights[e.id]
      if (beatsWeight(e.id, mx, cur ? cur.w : 0)) s.exWeights[e.id] = { w: mx, d: w.d }
    }
    // En su sitio por fecha y hora, con la marca de cambio que usa la sincronización
    if (!s.workouts.some(x => x.id === w.id)) s.workouts = insertChronological(s.workouts, stampWorkout(w))
    out.confirmed++
  }
  return out
}

// Medidas de la revisión de Aezio (Bitácora): un solo elemento con varias fechas. Las medidas
// personalizadas llevan id fijo para no duplicarse nunca.
const AEZIO_REVIEW_NOTE = 'Revisión Aezio'
const AEZIO_READING_ID = 'aezio'
const AEZIO_CUSTOM = [
  { id: 'aezio-muscle-kg', name: 'Masa muscular', unit: 'kg' },
  { id: 'aezio-water-pct', name: 'Agua', unit: '%' },
  { id: 'aezio-visceral', name: 'Grasa visceral', unit: 'none' },
  { id: 'aezio-fat-kg', name: 'Masa grasa', unit: 'kg' }
]

/**
 * Aplica una revisión de Aezio: `item.entries` = [{ d, weight?, chest?, ..., custom?: { 'aezio-…': n } }].
 * Lo de Aezio gana sobre lo que hubiera ese día; las demás medidas del día se conservan. El peso va
 * en kg y se guarda en la unidad del perfil; las medidas, en cm (canónico). Aplicar dos veces lo
 * mismo no cambia nada (ni siquiera la marca de cambio). Devuelve cuántas fechas cambiaron.
 */
export function applyCoachMeasure(s, item) {
  const entries = Array.isArray(item && item.entries) ? item.entries : []
  let changed = 0
  const now = Date.now()
  const unit = s.unit === 'lb' ? 'lb' : 'kg'
  for (const e of entries) {
    if (!e || typeof e !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(e.d || '')) continue
    let touched = false
    // Peso: la lectura de Aezio sustituye a las demás de ese día.
    if (Number(e.weight) > 0) {
      const w = convertBodyWeight(Number(e.weight), 'kg', unit)
      const day = (s.bodyweight || []).find(b => b && b.d === e.d)
      const rs = day ? readingsOf(day) : []
      const mine = rs.find(r => r.id === AEZIO_READING_ID)
      if (!(rs.length === 1 && mine && Number(mine.w) === Math.round(w * 10) / 10)) {
        // Primero la de Aezio y luego fuera las otras: así el día nunca se queda vacío.
        addWeighIn(s, { d: e.d, at: null, w, t: now, id: AEZIO_READING_ID }, dailyModeOf(s))
        for (const r of rs) if (r.id !== AEZIO_READING_ID) removeWeighIn(s, e.d, r.id, now, dailyModeOf(s))
        touched = true
      }
    }
    // Medidas (cm, %) y personalizadas.
    const custom = e.custom && typeof e.custom === 'object' ? e.custom : {}
    const customIds = AEZIO_CUSTOM.filter(c => custom[c.id] != null)
    const builtin = MEASUREMENT_KEYS.filter(k => e[k] != null)
    if (builtin.length || customIds.length) {
      s.customMeasurements = Array.isArray(s.customMeasurements) ? s.customMeasurements : []
      for (const c of customIds) {
        if (!s.customMeasurements.some(x => x && x.id === c.id)) s.customMeasurements.push({ ...c, enabled: true })
      }
      s.measurements = Array.isArray(s.measurements) ? s.measurements : []
      const i = s.measurements.findIndex(m => m && m.d === e.d)
      const old = i >= 0 ? normalizeMeasurementEntry(s.measurements[i], s.customMeasurements) : emptyMeasurement(e.d, s.customMeasurements)
      const raw = { ...old, other: old.other.map(o => ({ ...o })) }
      for (const k of builtin) raw[k] = e[k]
      for (const c of customIds) {
        const o = raw.other.find(x => x.id === c.id)
        if (o) { o.value = custom[c.id]; o.unit = c.unit; o.name = c.name }
        else raw.other.push({ id: c.id, name: c.name, value: custom[c.id], unit: c.unit })
      }
      if (!raw.note) raw.note = AEZIO_REVIEW_NOTE
      const next = normalizeMeasurementEntry(raw, s.customMeasurements)
      if (i < 0 || JSON.stringify(next) !== JSON.stringify(old)) {
        next.t = Math.max(now, Number(old.t) + 1 || 0)
        if (i >= 0) s.measurements[i] = next
        else s.measurements.push(next)
        s.measurements.sort((a, b) => a.d.localeCompare(b.d))
        touched = true
      }
      // Que lo recibido se vea: una medida opcional apagada (abdomen, % graso) se enciende.
      const enabled = Array.isArray(s.measurementEnabled) ? s.measurementEnabled : DEFAULT_MEASUREMENT_KEYS
      const missing = builtin.filter(k => !enabled.includes(k))
      if (missing.length) s.measurementEnabled = [...enabled, ...missing]
    }
    if (touched) changed++
  }
  return changed
}

/**
 * Aplica lo que el entrenador dejó en espera (planes enteros o ajustes), en orden.
 * Devuelve qué se aplicó, para avisar al cliente con el mensaje que toca.
 */
export function applyCoachPending(s, items) {
  const result = { plans: 0, exercises: 0, confirmed: 0, rejected: 0, measures: 0 }
  for (const item of Array.isArray(items) ? items : []) {
    try {
      if (item.kind === 'plan') { if (applyCoachPlan(s, parseCoachPlan(item.bundle, s.unit === 'lb' ? 'lb' : 'kg'))) result.scheduled = (result.scheduled || 0) + 1; result.plans++ }
      else if (item.kind === 'patch') result.exercises += applyCoachPatch(s, item)
      else if (item.kind === 'measure') result.measures += applyCoachMeasure(s, item)
      else if (item.kind === 'confirm') { const c = applyCoachConfirm(s, item); result.confirmed += c.confirmed; result.rejected += c.rejected }
    } catch (e) { /* un envío ilegible no debe bloquear los demás */ }
  }
  return result
}
