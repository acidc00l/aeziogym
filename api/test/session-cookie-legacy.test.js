/* Cookie antigua `gymsid` (fase284). Con el origen en https la cookie de sesión es `__Host-gymsid`
   y la antigua solo vale para sesiones emitidas antes del 2026-11-27T00:00:00Z (la emisión se
   deduce de exp - SESSION_DAYS). Una cookie antigua con sesión posterior se ignora como si no
   estuviera; la cookie nueva y el Bearer no cambian. Se pregunta a /api/config, que dice si la
   petición trae sesión (signed_in). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const UID = 'u_legacy_1';
const DIA = 86400000;
const CORTE = Date.parse('2026-11-27T00:00:00Z');

// Sesión firmada con la emisión indicada (exp = emisión + 90 días, el valor por defecto).
const mint = emision => {
  const payload = `${UID}:${emision + 90 * DIA}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
// Anterior al corte pero sin caducar: el test solo vale mientras exp (corte + 85 días = 2027-02-20) no pase.
const antes = () => mint(CORTE - 5 * DIA);
const despues = () => mint(Date.now());      // emitida ahora

async function startServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-legacy-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [{ id: UID, name: 'L', created: new Date().toISOString() }], creds: [], subs: [], invites: []
  }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'https://gym.example.test', RP_ID: 'gym.example.test', INVITE_ONLY: '1', ALLOW_GUEST: '0', COACH_DISABLED: '', MEDIA_UPLOADS: '0', SESSION_DAYS: '' }
  });
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const port = await boundPort(child, () => log);
  return `http://127.0.0.1:${port}`;
}

test('cookie antigua gymsid: solo vale si la sesión es anterior al corte; la nueva y el Bearer no cambian', async t => {
  const api = await startServer(t);
  const firmado = async headers => (await fetch(`${api}/api/config`, { headers }).then(r => r.json())).signed_in;

  assert.equal(await firmado({}), false, 'sin nada, nadie');
  assert.equal(await firmado({ Cookie: `gymsid=${antes()}` }), true, 'antigua con sesión anterior al corte: vale');
  assert.equal(await firmado({ Cookie: `gymsid=${despues()}` }), false, 'antigua con sesión posterior al corte: se ignora');
  assert.equal(await firmado({ Cookie: `__Host-gymsid=${despues()}` }), true, 'cookie nueva: vale');
  assert.equal(await firmado({ Cookie: `__Host-gymsid=${despues()}; gymsid=${despues()}` }), true, 'la nueva manda aunque haya antigua posterior');
  assert.equal(await firmado({ Cookie: `gymsid=${antes()}; gymsid=${antes()}` }), true, 'dos iguales no es sombra: vale');
  const a = antes(), b = mint(CORTE - 6 * DIA);
  assert.equal(await firmado({ Cookie: `gymsid=${a}; gymsid=${b}` }), false, 'dos antiguas con valores distintos: como hoy, nada');
  assert.equal(await firmado({ Cookie: `gymsid=${despues()}; gymsid=${antes()}` }), false, 'distintas, una posterior: nada');
  assert.equal(await firmado({ Cookie: 'gymsid=u_legacy_1:99999999999999:0.notarealmac' }), false, 'firma falsa: nada');

  // Bearer intacto; con una antigua posterior (ignorada) sigue valiendo el Bearer, como sin cookie.
  assert.equal(await firmado({ Authorization: `Bearer ${despues()}` }), true, 'Bearer vale');
  assert.equal(await firmado({ Authorization: `Bearer ${despues()}`, Cookie: `gymsid=${despues()}` }), true, 'antigua posterior ignorada: vale el Bearer');
  assert.equal(await firmado({ Authorization: 'Bearer basura', Cookie: `gymsid=${despues()}` }), false, 'Bearer inválido sigue sin valer');
});
