// The interface store of the read-only Progress build (src/coach-progress.jsx), in place of
// store/useUI.js there. The real one carries the rest timer, sounds, push and the workout's
// holds, and imports the server client; the Progress screen only opens the picker sheets
// (exercise, period, chart) and needs nothing else. Same shape for what it has.
import { create } from 'zustand'

let seq = 0

export const useUI = create((set, get) => ({
  sheets: [],
  openSheet(render, { kind = 'sheet', locked = false, wide = false } = {}) {
    const id = 'sheet-' + (++seq)
    set(s => ({ sheets: [...s.sheets, { id, render, kind, locked, wide }] }))
    const close = () => get().closeSheet(id)
    return { id, close, lock: v => set(s => ({ sheets: s.sheets.map(x => (x.id === id ? { ...x, locked: v } : x)) })) }
  },
  closeSheet(id) { set(s => ({ sheets: s.sheets.filter(x => x.id !== id) })) },
  closeAll() { set({ sheets: [] }) },
  // No toasts in a view that cannot change anything.
  toast() {},
}))
