/* fase300: PUT /api/data no puede bloquear el hilo único. Tope total de celdas de la búsqueda de
   ejercicios repetidos (sync-stamps.js) y límite de 30 PUT por minuto y perfil (budgets.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';
import { stampPut, keepUnknown, LCS_PUT_CELLS } from '../sync-stamps.js';
import * as antes from './fixtures/sync-stamps-fase299.js';
import { createBudgets, createTimeBudget, BUDGETS } from '../budgets.js';

const clone = x => JSON.parse(JSON.stringify(x));
const mk = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const base = { lang: 'es', workouts: [], routines: [] };

test('el caso malo de 2,3 MB (1300 rutinas x 200 ejercicios con id repetido) tarda menos de 1 s', () => {
  const rep = k => mk(1300, i => ({ id: 'r' + i, ex: mk(200, j => ({ id: (j + k) % 2 })) }));
  const cur = { ...base, routines: rep(0) };
  const body = JSON.stringify({ ...base, routines: rep(1) });
  assert.ok(body.length > 2e6 && body.length < 5 * 1048576);
  const t0 = performance.now();
  stampPut(clone(cur), JSON.parse(body), { overRead: true, stamped: false });
  const ms = performance.now() - t0;
  assert.ok(ms < 1000, `tardó ${ms.toFixed(0)} ms`);
});

test('con presupuesto sin gastar, una rutina con ids repetidos se empareja exactamente igual que antes', () => {
  // El mismo ejercicio varias veces, uno añadido, uno quitado y uno movido; con campos que solo
  // trae la copia guardada (se vuelven a poner en la pareja que toca).
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (const n of [10, 20, 35, 50]) {
    const ids = mk(n, () => 'e' + rnd(6));
    const viejo = ids.map((id, i) => ({ id, name: 'v' + i, extra: 'solo-guardado-' + i }));
    const nuevo = ids.slice();
    nuevo.splice(rnd(n), 1);
    nuevo.splice(rnd(n), 0, 'e' + rnd(6));
    const next = nuevo.map((id, i) => ({ id, name: 'n' + i }));
    const cur = { ...base, routines: [{ id: 'r1', name: 'A', ex: viejo }, { id: 'r2', name: 'B', ex: clone(viejo) }] };
    const sent = { ...base, routines: [{ id: 'r1', name: 'A', ex: clone(next) }, { id: 'r2', name: 'B', ex: clone(next) }] };
    const a = antes.stampPut(clone(cur), clone(sent), { overRead: true, stamped: false, now: 1e12 });
    const b = stampPut(clone(cur), clone(sent), { overRead: true, stamped: false, now: 1e12 });
    assert.deepEqual(b, a, `n=${n}`);
    // Y de verdad se ha emparejado algo (el test no es vacío).
    assert.ok(b.routines[0].ex.some(x => x.extra), `n=${n}: nada emparejado`);
  }
});

test('el presupuesto se comparte entre las parejas de un envío y no se guarda entre envíos', () => {
  const lista = k => mk(200, j => ({ id: (j + k) % 2 }));
  const doc = k => ({ ...base, routines: mk(100, i => ({ id: 'r' + i, ex: lista(k) })) });
  const presup = { cells: LCS_PUT_CELLS };
  keepUnknown(doc(0), doc(1), presup);
  assert.ok(presup.cells >= 0 && presup.cells < 40000, 'se ha gastado casi todo: ' + presup.cells);
  const otro = { cells: LCS_PUT_CELLS };
  keepUnknown(doc(0), doc(1), otro);
  assert.equal(otro.cells, presup.cells, 'cada envío parte del presupuesto entero');
  // Sin segundo argumento, cada llamada trae el suyo.
  assert.doesNotThrow(() => keepUnknown(doc(0), doc(1)));
});

test('el presupuesto de PUT /api/data: 30 por minuto, el 31.º se rechaza y el minuto siguiente vuelve', () => {
  assert.deepEqual(BUDGETS['data.put'], { max: 30, windowMs: 60000 });
  let t = 1e12;
  const b = createBudgets({ now: () => t });
  try {
    for (let i = 0; i < 30; i++) assert.equal(b.take('data.put', 'u1'), 0, 'PUT ' + (i + 1));
    const espera = b.take('data.put', 'u1');
    assert.ok(espera >= 1 && espera <= 60, 'espera ' + espera);
    assert.equal(b.take('data.put', 'u2'), 0, 'otro perfil no comparte el tope');
    t += 60001;
    assert.equal(b.take('data.put', 'u1'), 0, 'el minuto siguiente vuelve a funcionar');
  } finally { b.stop(); }
});

test('el servidor: el PUT 31.º en un minuto es un 429 con Retry-After y nada se pierde', async t => {
  const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const SECRET = crypto.randomBytes(32).toString('hex');
  const UID = 'u_put_1';
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-put-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [{ id: UID, name: 'One', created: new Date().toISOString() }], creds: [], subs: [], invites: []
  }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost' }
  });
  let log = '';
  child.stdout.on('data', d => log += d);
  child.stderr.on('data', d => log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const port = await boundPort(child, () => log);
  const payload = `${UID}:${Date.now() + 86400000}:0`;
  const cookie = `gymsid=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
  const put = (n, big = false) => fetch(`http://127.0.0.1:${port}/api/data`, {
    method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: { workouts: [], routines: [{ id: 'r' + n, name: 'Rutina ' + n, ex: [] }], pad: big ? 'x'.repeat(1 << 20) : '' }, stamped: true })
  });
  let ultimo;
  for (let i = 0; i < 30; i++) { ultimo = await put(i); assert.equal(ultimo.status, 200, 'PUT ' + (i + 1)); }
  const r = await put(99, true);   // con 1 MB de cuerpo: el rechazo no se queda a medias
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  const j = await r.json();
  assert.equal(j.code, 'rate-limited');
  const guardado = JSON.parse(fs.readFileSync(path.join(dataDir, 'state-' + UID + '.json'), 'utf8'));
  assert.equal(guardado.routines[0].id, 'r29', 'el 429 no escribe nada');
  // Las lecturas no cuentan.
  const g = await fetch(`http://127.0.0.1:${port}/api/data`, { headers: { Cookie: cookie } });
  assert.equal(g.status, 200);
});

test('presupuesto de tiempo (fase300b): se cobra después, agota a los 5000 ms y se libera con la ventana', () => {
  let t = 1e12;
  const b = createTimeBudget({ maxMs: 5000, windowMs: 60000, now: () => t });
  assert.equal(b.check('u1'), 0);
  b.charge('u1', 2500); t += 1000;
  assert.equal(b.check('u1'), 0, 'con 2500 gastados aún puede');
  b.charge('u1', 2600);   // una petición en curso nunca se corta: se pasa y se cobra
  const espera = b.check('u1');
  assert.ok(espera >= 58 && espera <= 59, 'espera ' + espera);
  assert.equal(b.check('u2'), 0, 'otro perfil no comparte el tope');
  b.charge('u1', -5); b.charge('u1', NaN);
  t += 59001;
  assert.equal(b.check('u1'), 0, 'la ventana siguiente vuelve a funcionar');
  b.charge('u1', 100);
  assert.equal(b.size, 1);
});

test('el servidor: varios PUT con deleted de 110k claves agotan el tiempo del perfil y el bloqueo total queda corto', async t => {
  const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const SECRET = crypto.randomBytes(32).toString('hex');
  const UID = 'u_put_2';
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-put2-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [{ id: UID, name: 'One', created: new Date().toISOString() }], creds: [], subs: [], invites: []
  }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost' }
  });
  let log = '';
  child.stdout.on('data', d => log += d);
  child.stderr.on('data', d => log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const port = await boundPort(child, () => log);
  const payload = `${UID}:${Date.now() + 86400000}:0`;
  const cookie = `gymsid=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
  const big = k => { const d = {}; for (let i = 0; i < 110000; i++) d['k' + i] = 1700000000000 + i + k; return d; };
  const put = k => fetch(`http://127.0.0.1:${port}/api/data`, {
    method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: { workouts: [], routines: [], deleted: { workouts: big(k) }, edited: big(k) }, stamped: false })
  });
  const cuerpos = []; for (let k = 0; k < 8; k++) cuerpos.push(k);
  let gastado = 0, primero429 = 0, r;
  for (const k of cuerpos) {
    const t0 = performance.now();
    r = await put(k);
    const ms = performance.now() - t0;
    if (r.status === 429) { primero429 = k + 1; assert.equal((await r.json()).code, 'rate-limited'); assert.ok(Number(r.headers.get('retry-after')) >= 1); break; }
    assert.equal(r.status, 200);
    gastado += ms;
  }
  assert.ok(primero429 > 0, 'ninguno de los 8 PUT recibió 429');
  assert.ok(primero429 <= 8, 'el 429 llegó en el PUT ' + primero429);
  // Lo que se llegó a procesar cabe en ~5 s más el último PUT (que nunca se corta).
  assert.ok(gastado < 5000 + 4000, 'procesado ' + gastado.toFixed(0) + ' ms');
});
