// The read-only build of the Progress screen (src/coach-progress.jsx, vite.coach.config.js) that the
// trainer sees in Aezio's web panel. That build defines __AEZIO_READONLY__ as true; the app's own
// build never does, so here it is always false and the screens behave exactly as before.
// A function, so that a test can switch the mode on and off.
/* global __AEZIO_READONLY__ */
export const readonlyView = () => typeof __AEZIO_READONLY__ !== 'undefined' && __AEZIO_READONLY__ === true
// The same, fixed when the module loads: for code that runs at import (lib/exercises.js), which a
// build can then drop outright from the read-only bundle.
export const READONLY_BUILD = typeof __AEZIO_READONLY__ !== 'undefined' && __AEZIO_READONLY__ === true
