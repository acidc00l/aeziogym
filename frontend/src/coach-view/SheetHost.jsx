// The sheets of the read-only Progress build (the pickers for exercise, chart and period).
// Not components/Modals.jsx: that one pushes browser-history entries, pins the body and rewinds
// history when a sheet closes, which inside the trainer's panel (an iframe as tall as its
// content) would add entries to the panel's own history. Same markup and classes, so the sheets
// look like the app's; no history, no body pin.
//
// The iframe has no scroll of its own (the panel grows it to the content), so a sheet fixed to
// "the screen" would sit at the bottom of a very tall frame. The host therefore lays a box over
// the part of the frame the person is looking at (from the panel's scroll position, when the page
// is on the same origin) and the sheet is fixed inside it: an ancestor with a transform is the
// containing block of fixed descendants.
import { useEffect, useState } from 'react'
import { useUI } from '../store/useUI.js'

// The part of this frame that is on screen, in the frame's own coordinates.
export function visibleBand() {
  try {
    const frame = window.frameElement
    if (!frame || !window.parent || window.parent === window) throw new Error('no frame')
    const rect = frame.getBoundingClientRect()
    const top = Math.max(0, -rect.top)
    const bottom = Math.min(rect.height, window.parent.innerHeight - rect.top)
    return { top, height: Math.max(240, bottom - top) }
  } catch {
    return { top: 0, height: window.innerHeight }
  }
}

function Sheet({ sheet, close }) {
  const kind = sheet.kind === 'center' ? 'center' : 'sheet'
  const body = sheet.render(close)
  return <div>
    <div className="mback" onClick={() => { if (!sheet.locked) close() }} />
    <div className={kind === 'center' ? 'center' + (sheet.wide ? ' wide' : '') : 'sheet'} role="dialog" aria-modal="true" tabIndex={-1}
      ref={el => { if (el) { const title = el.querySelector('h1, h2, h3')?.textContent?.trim(); if (title) el.setAttribute('aria-label', title) } }}>
      {kind === 'sheet' && <div className="grab" />}
      {body}
    </div>
  </div>
}

export default function SheetHost() {
  const sheets = useUI(s => s.sheets)
  const closeSheet = useUI(s => s.closeSheet)
  const [band, setBand] = useState(visibleBand)
  useEffect(() => {
    if (!sheets.length) return
    const update = () => setBand(visibleBand())
    update()
    const onKey = e => {
      const top = useUI.getState().sheets.at(-1)
      if (e.key === 'Escape' && top && !top.locked) useUI.getState().closeSheet(top.id)
    }
    window.addEventListener('keydown', onKey)
    let parent = null
    try { parent = window.parent !== window ? window.parent : null; parent?.addEventListener('scroll', update, { passive: true }); parent?.addEventListener('resize', update) } catch { parent = null }
    return () => {
      window.removeEventListener('keydown', onKey)
      try { parent?.removeEventListener('scroll', update); parent?.removeEventListener('resize', update) } catch { /* the page went away */ }
    }
  }, [sheets.length])
  if (!sheets.length) return null
  return <div className="coach-sheet-box" style={{ position: 'absolute', left: 0, right: 0, top: band.top, height: band.height, transform: 'translateZ(0)', pointerEvents: 'none', zIndex: 100 }}>
    <div id="modal-root" className="open" style={{ pointerEvents: 'auto' }}>
      {sheets.map(s => <Sheet key={s.id} sheet={s} close={() => closeSheet(s.id)} />)}
    </div>
  </div>
}
