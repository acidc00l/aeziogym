// A client profile for the read-only Progress tests: ten weeks of push, legs and pull sessions with
// effort ratings, weigh-ins, a weekly plan, a custom exercise and a workout kept out of progression.
// Everything is relative to NOW so the figures do not drift with the calendar.
export const NOW = new Date('2026-12-10T12:00:00').getTime()
const DAY = 86400000
const iso = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

const sets = (w, reps, n, rir) => Array.from({ length: n }, (_, i) => ({ w, r: reps, done: true, ...(rir != null ? { rir: Math.max(0, rir - (i === n - 1 ? 1 : 0)) } : {}) }))
const entry = (id, w, reps, n, rir, extra = {}) => ({ id, target: { id, sets: n, reps }, sets: sets(w, reps, n, rir), ...extra })

const DAYS = [
  { name: 'Push', routineId: 'r-push', entries: p => [entry('0025', 60 + p, 5, 4, 2), entry('0334', 8 + p / 5, 12, 3, 1), entry('0194', 20 + p / 2, 10, 3, 2)] },
  { name: 'Legs', routineId: 'r-legs', entries: p => [entry('0043', 80 + p * 1.5, 5, 4, 2), entry('0085', 70 + p, 8, 3, 3), entry('0585', 45 + p, 12, 3, 1)] },
  { name: 'Pull', routineId: 'r-pull', entries: p => [entry('3017', 60 + p, 6, 4, 2), entry('0160', 40 + p, 10, 3, 2), entry('1432', 30, 8, 3, null)] },
]

export function fixtureState(overrides = {}) {
  const workouts = []
  for (let i = 0; i < 24; i++) {
    const at = NOW - (68 - i * 3) * DAY - 6 * 3600000
    const day = DAYS[i % 3]
    const progress = Math.floor(i / 3) * 2.5
    workouts.push({
      id: 'w' + i, d: iso(at), start: at, end: at + 3600000, name: day.name, routineId: day.routineId,
      entries: day.entries(progress),
    })
  }
  // a run, so the cardio card has something to show
  for (const w of workouts.slice(-6)) w.entries.push({ id: '3893', target: { id: '3893' }, sets: [{ sec: 1500, km: 7, done: true }] })
  // The client kept this one out of progression: Progress must not count it.
  const keptOut = NOW - 2 * DAY
  workouts.push({
    id: 'w-out', d: iso(keptOut), start: keptOut, end: keptOut + 1800000, name: 'Mobility', excludeFromProgression: true,
    entries: [entry('0084', 0, 12, 3, null)],
  })
  // weekly at first, then every other day for the last three weeks (enough for the weekly rate)
  const bodyweight = [
    ...Array.from({ length: 6 }, (_, i) => ({ d: iso(NOW - (63 - i * 7) * DAY), w: 82 - i * 0.3 })),
    ...Array.from({ length: 11 }, (_, i) => ({ d: iso(NOW - (20 - i * 2) * DAY), w: 80.5 - i * 0.2 })),
  ]
  return {
    unit: 'kg', body: 'male', theme: 'dark', lang: 'en', targetW: 76, weekStart: 1,
    bodyweight, workouts,
    routines: [
      { id: 'r-push', name: 'Push', emoji: 'dumbbell', ex: [{ id: '0025', sets: 4, reps: 5 }, { id: '0334', sets: 3, reps: 12 }, { id: '0194', sets: 3, reps: 10 }] },
      { id: 'r-legs', name: 'Legs', emoji: 'dumbbell', ex: [{ id: '0043', sets: 4, reps: 5 }, { id: '0085', sets: 3, reps: 8 }, { id: '0585', sets: 3, reps: 12 }] },
      { id: 'r-pull', name: 'Pull', emoji: 'dumbbell', ex: [{ id: '3017', sets: 4, reps: 6 }, { id: '0160', sets: 3, reps: 10 }] },
    ],
    week: { 1: ['r-push'], 3: ['r-legs'], 5: ['r-pull'] },
    customEx: [{ id: 'custom-cable-fly', n: 'Mi aperturas en polea', bp: 'chest', tg: 'pectorals', eq: 'cable', sm: [], custom: true }],
    cardioGoals: [{ kind: 'any', unit: 'min', v: 90 }],
    ...overrides,
  }
}

/** The state with the client's own switches off: Effort, Body, Motivation, Strength levels. */
export const modulesOff = () => ({ effort: false, body: false, motivation: false, strength: false })
