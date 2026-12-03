// @vitest-environment happy-dom
// Fase262: at the end of a rest on the web there is ONE notice. The server's push (booked when the
// rest starts) and the page's own notification used to fire together, and the system showed both.
// The push is the notice whenever it is booked and the page is hidden; the page posts its own only
// when no push is booked (the booking failed, or a guest) and the page is hidden; on screen the
// chime and the toast are the notice and the push is cancelled.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({ ok: true })) }))

import { api } from '../lib/api.js'
import { useUI } from './useUI.js'
import { useStore } from './useStore.js'

let showNotification, originalSettings
const hide = hidden => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
}
const calls = path => api.mock.calls.filter(([p]) => p === path).map(([, o]) => (o?.body ? JSON.parse(o.body) : {}))
const withNextSet = () => useStore.setState({ S: { ...useStore.getState().S, sound: false, unit: 'kg', active: { id: 'a', cur: 0, entries: [
  { id: 'x1', n: 'Curl', target: { mode: 'reps' }, sets: [{ w: 12, r: 10, done: true }, { w: 12, r: 10, done: false }] }] } } })
const rest = async ({ hiddenAtEnd }) => {
  useUI.getState().startRest(2, 0)
  await vi.advanceTimersByTimeAsync(0)
  if (hiddenAtEnd) hide(true)
  await vi.advanceTimersByTimeAsync(3000)
}

beforeEach(() => {
  vi.useFakeTimers()
  originalSettings = useStore.getState().S
  useStore.setState({ S: { ...originalSettings, sound: false }, user: { id: 'u1' } })
  useUI.setState({ timer: null })
  api.mockClear(); api.mockImplementation(() => Promise.resolve({ ok: true }))
  showNotification = vi.fn()
  globalThis.Notification = Object.assign(vi.fn(), { permission: 'granted', requestPermission: vi.fn() })
  window.Notification = globalThis.Notification
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ showNotification, getNotifications: async () => [], pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example/x' }) } }) },
  })
})
afterEach(() => {
  useUI.getState().stopRest()
  hide(false)
  useStore.setState({ S: originalSettings, user: null })
  delete globalThis.Notification
  vi.useRealTimers()
})

describe('one notice at the end of a rest (web)', () => {
  it('the push is booked with the title and the set waiting', async () => {
    withNextSet()
    await rest({ hiddenAtEnd: false })
    const [book] = calls('/api/push/rest-timer')
    expect(book).toMatchObject({ seconds: 2, title: 'Rest’s over', next: 'Curl, 12 kg × 10' })
  })

  it('hidden with the push booked: the push rings alone, the page posts nothing and does not cancel it', async () => {
    withNextSet()
    await rest({ hiddenAtEnd: true })
    expect(showNotification).not.toHaveBeenCalled()
    expect(calls('/api/push/rest-timer/cancel')).toHaveLength(0)
  })

  it('hidden with no push booked (the booking failed): the page posts the one notice, with the set', async () => {
    withNextSet()
    api.mockImplementation(path => path === '/api/push/rest-timer' ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true }))
    await rest({ hiddenAtEnd: true })
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0][0]).toBe('Rest’s over')
    expect(showNotification.mock.calls[0][1]).toMatchObject({ body: 'Curl, 12 kg × 10', tag: 'rest-timer' })
  })

  it('a guest has no push booked: the page posts the one notice', async () => {
    withNextSet()
    useStore.setState({ user: null })
    await rest({ hiddenAtEnd: true })
    expect(calls('/api/push/rest-timer')).toHaveLength(0)
    expect(showNotification).toHaveBeenCalledTimes(1)
  })

  it('on screen: no notification of the page, and the push is cancelled', async () => {
    withNextSet()
    await rest({ hiddenAtEnd: false })
    expect(showNotification).not.toHaveBeenCalled()
    expect(calls('/api/push/rest-timer/cancel')).toHaveLength(1)
  })

  it('with no set left, the push carries the general title and no set', async () => {
    useStore.setState({ S: { ...useStore.getState().S, sound: false, active: { id: 'a', cur: 0, entries: [] } } })
    await rest({ hiddenAtEnd: false })
    const [book] = calls('/api/push/rest-timer')
    expect(book.title).toBe('Rest’s over. Next set!')
    expect(book.next).toBeUndefined()
  })
})
