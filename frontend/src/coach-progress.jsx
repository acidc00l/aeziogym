// The read-only Progress screen for the trainer's panel (vite.coach.config.js builds this, not the app).
//
// The web page that embeds it gives:
//   <div id="root"></div>
//   <script type="application/json" id="aezio-progress-data">{"state": {...}, "theme": "light"|"dark", "lang": "es"}</script>
// `state` is the client's profile document as the server keeps it (state-<id>.json); it is loaded
// the way the app loads its own (lib/state-defaults.js) and shown with views/Stats.jsx, the same
// screen and the same lib/ calculations the client sees. Nothing is written, nothing is fetched,
// and storage and cookies are never touched. The page's height is posted to the parent so the
// panel can size the frame: { type: 'aezio-progreso-height', h }.
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import './index.css'
import './coach-progress.css'
import { useStore, loadReadonlyProfile } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { bindUI } from './components/ui.jsx'
import { setAezioBuild } from './lib/build-caps.js'
import { setLang } from './lib/i18n.js'
import { accentValue, applyAccent } from './lib/accent.js'
import Stats from './views/Stats.jsx'
import SheetHost from './coach-view/SheetHost.jsx'

bindUI(useUI)
// The same offer as the client's app: AezioGym (its exercise names in Spanish, the modules it lacks).
setAezioBuild(true)

const readPage = () => {
  const node = document.getElementById('aezio-progress-data')
  const data = JSON.parse(node?.textContent || '{}')
  return {
    state: data && typeof data.state === 'object' && data.state ? data.state : {},
    theme: data?.theme === 'dark' ? 'dark' : 'light',
    lang: typeof data?.lang === 'string' && data.lang ? data.lang : 'es',
  }
}

// The frame's height to the panel, now and whenever it changes.
function reportHeight() {
  let last = -1
  const send = () => {
    const h = Math.ceil(document.body.getBoundingClientRect().height)
    if (h === last) return
    last = h
    try { window.parent.postMessage({ type: 'aezio-progreso-height', h }, location.origin) } catch { /* no parent */ }
  }
  new ResizeObserver(send).observe(document.body)
  send()
}

async function start() {
  const root = document.getElementById('root')
  let page
  try { page = readPage() } catch {
    root.textContent = 'No se han podido leer los datos de progreso.'
    reportHeight()
    return
  }
  loadReadonlyProfile(page.state)
  const S = useStore.getState().S
  const html = document.documentElement
  html.dataset.theme = page.theme
  applyAccent(html, accentValue(S), page.theme)
  // Only Spanish is in this build; any other language the page asks for reads in English.
  await setLang(page.lang, true, false)
  // The app wraps its screens in #app (layout and the rules scoped to it in index.css).
  createRoot(root).render(
    <MemoryRouter initialEntries={['/stats']}>
      <div id="app"><Stats /></div>
      <SheetHost />
    </MemoryRouter>
  )
  reportHeight()
}

// Whatever fails, the panel gets a sentence and a height instead of an empty frame.
start().catch(() => {
  const root = document.getElementById('root')
  if (root && !root.childElementCount) root.textContent = 'No se ha podido mostrar el progreso.'
  reportHeight()
})
