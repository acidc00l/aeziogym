// What views/Stats.jsx takes from sheets.jsx, for the read-only Progress build (src/coach-progress.jsx),
// in place of the real file there: sheets.jsx is the app's editing sheets (4,900 lines, with the
// workout editor, imports, photos and the server client), none of which a trainer's read-only view
// may carry. Stats offers none of these buttons in that build (lib/readonly-view.js), so the
// opener functions only exist to satisfy the imports; the two bits of display Stats does use are
// here as the same presentation, without a tap target: the recent-workout row and the weight-change colour.
import { useStore } from '../store/useStore.js'
import { glyphOf } from '../lib/glyphs.js'
import { fmtDate, fmtVol, durPart } from '../lib/format.js'
import { sessionVolume, setsDone } from '../lib/history.js'
import { tn } from '../lib/i18n.js'
import Icon from '../components/Icon.jsx'

const nothing = () => {}
export const bwSheet = nothing
export const goalSheet = nothing
export const calendarSheet = nothing
export const dayOverrideSheet = nothing
export const workoutDetailSheet = nothing
export const exerciseHistorySheet = nothing
export const weighInsSheet = nothing

// Same rule as sheets.jsx bwDeltaColor: toward the goal weight is good, away from it is not.
export function bwDeltaColor(delta, currentW) {
  const target = useStore.getState().S.targetW
  if (!delta) return 'var(--label-2)'
  if (!target) return 'var(--label)'
  const up = target > currentW
  return (delta > 0) === up ? 'var(--acc-ink)' : 'var(--red-ink)'
}

// Same row as sheets.jsx WorkoutRow, minus the photo count and the arrow: nothing opens from it here.
export function WorkoutRow({ w }) {
  const st = useStore(s => s.S)
  const glyph = glyphOf((st.routines.find(r => r.id === w.routineId) || {}).emoji)
  return <div className="item">
    <span className="lrow-i" style={{ width: 34, height: 34, borderRadius: 8, fontSize: 19 }}><Icon name={glyph} /></span>
    <div className="grow"><div className="tt">{w.name}</div>
      <div className="ss">{[fmtDate(w.d, true), ...durPart(w.end - w.start), tn('{0} set', '{0} sets', setsDone(w)), fmtVol(sessionVolume(w, st), st.unit)].join(' · ')}</div></div>
    {w.prs && w.prs.length > 0 && <span className="pr"><Icon name="trophy" />{w.prs.length} PR</span>}
  </div>
}
