/* Per-account budgets for the trainer, gym and library routes, in one place (rate-limit.js does
 * the counting). A budget is per profile id, so a whole gym behind one address never shares one.
 * Over budget the route answers 429 with Retry-After and code 'rate-limited'. */
import { createBackoff, createWindow } from './rate-limit.js';

const H = 3600000;
export const BUDGETS = {
  // Trainer side (design 8.3)
  'trainer.code': { max: 20, windowMs: 24 * H },      // new invite codes per trainer per day
  'trainer.list': { max: 120, windowMs: H },          // member list and requests
  'trainer.detail': { max: 600, windowMs: H },        // one member's projection (dashboard, later)
  'trainer.ops': { max: 300, windowMs: H },           // writes into members' plans (later)
  'trainer.comment': { max: 100, windowMs: H },
  'trainer.photo': { max: 1200, windowMs: H },        // progress photos, one file per call
  'trainer.answer': { max: 300, windowMs: H },        // confirm, decline, disconnect
  // Member side
  'sharing.read': { max: 600, windowMs: H },          // the sharing page, the log, the export
  'sharing.write': { max: 60, windowMs: H },          // connect, change, disconnect, leave
  // Admin
  'admin.gyms': { max: 300, windowMs: H },
  'data.admin': { max: 300, windowMs: H },            // ADMIN_DATA_VIEW reads
  'data.put': { max: 30, windowMs: 60000 },            // PUT /api/data (fase300), por perfil y minuto
  // Shared library (docs/dev/SHARED-LIBRARY-API.md)
  'library.list': { max: 600, windowMs: H },
  'library.publish': { max: 20, windowMs: H },
  'library.edit': { max: 60, windowMs: H },
  'library.report': { max: 10, windowMs: H },
  'library.import': { max: 120, windowMs: H },
};

/** One window per budget. `take(name, key)` is 0 within budget, else the seconds to wait. */
export function createBudgets({ budgets = BUDGETS, now } = {}) {
  const wins = Object.fromEntries(Object.entries(budgets).map(([k, b]) => [k, createWindow({ ...b, ...(now ? { now } : {}) })]));
  const sweep = setInterval(() => { for (const w of Object.values(wins)) w.sweep(); }, 60000);
  sweep.unref?.();
  return {
    take(name, key) {
      const w = wins[name];
      if (!w) throw new Error('unknown budget ' + name);
      return w.take(String(key));
    },
    stop: () => clearInterval(sweep)
  };
}

/** Guessing codes: per address and per account, 10 wrong ones free, then a pause that doubles. */
export const createCodeGuard = ({ now } = {}) => ({
  addr: createBackoff({ free: 10, baseMs: 60000, maxMs: H, forgetMs: 24 * H, ...(now ? { now } : {}) }),
  acct: createBackoff({ free: 10, baseMs: 60000, maxMs: H, forgetMs: 24 * H, ...(now ? { now } : {}) })
});

/* fase300b: presupuesto de TIEMPO de proceso por clave. Una petición grande cuesta lo que tarda,
 * no una unidad: `check(key)` dice 0 si la clave aún puede, o los segundos que faltan para que la
 * ventana (fija, desde el primer cobro) se libere; `charge(key, ms)` suma lo que gastó una
 * petición ya terminada (nunca se corta una en curso: se cobra después). Sin estado en disco. */
export function createTimeBudget({ maxMs = 5000, windowMs = 60000, maxKeys = 10000, now = Date.now } = {}) {
  const map = new Map();
  const live = k => { const e = map.get(k); return e && now() - e.start < windowMs ? e : null; };
  return {
    check(key) {
      const e = live(String(key));
      return e && e.spent >= maxMs ? Math.max(1, Math.ceil((e.start + windowMs - now()) / 1000)) : 0;
    },
    charge(key, ms) {
      key = String(key);
      if (!(ms > 0)) return;
      let e = live(key);
      if (!e) {
        if (map.size >= maxKeys) { for (const [k, v] of map) if (now() - v.start >= windowMs) map.delete(k); if (map.size >= maxKeys) map.delete(map.keys().next().value); }
        e = { start: now(), spent: 0 };
        map.set(key, e);
      }
      e.spent += ms;
    },
    get size() { return map.size; }
  };
}
