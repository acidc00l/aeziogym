/* fase260: el endpoint de una suscripción push lo juzga un solo parser (WHATWG) y web-push recibe
   su href canónico. Antes la comprobación miraba new URL y web-push conectaba según url.parse, y
   `https://10.0.0.5;.evil.example/x` era una cosa para uno y otra para el otro. Aquí: los casos
   maliciosos y legítimos de net-guard.js, el diferencial entre parsers sobre todo el corpus y el
   servidor real (alta y envío). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pushEndpointError, pushEndpointHref, pushEndpointResolveError, parsePushHosts, pushHostAllowed } from '../net-guard.js';
import { boundPort } from './helpers.mjs';

const legit = [
  'https://fcm.googleapis.com/fcm/send/dXNlcjpwYXNz:APA91bH_abc-123',
  'https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB',
  'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAD%2f',
  'https://web.push.apple.com/QGv3x',
  'https://push.example/x',
  'https://FCM.GoogleAPIs.com:443/fcm/send/abc',
  'https://8.8.8.8/x',
  'https://[2606:4700::1111]/x',
  'https://münchen.example/x',           // IDN: llega como xn--
  'https://10.0.0.5%2eevil.example/x'    // WHATWG lo decodifica a un nombre de verdad; el href canónico ya no lleva el %
];

const malicious = [
  // el caso del informe: ';' corta el host para url.parse y no para WHATWG
  'https://10.0.0.5;.evil.example/x',
  'https://127.0.0.1;.evil.example/x',
  'https://169.254.169.254;.evil.example/latest/meta-data',
  'https://a.example;@10.0.0.5/x',
  'https://exa mple.com/x',
  'https://a_b.example/x',
  'https://evil.example./x',
  'https://a..example/x',
  'https://-a.example/x',
  'https://a.example\u0000.evil/x',
  // credenciales, esquema y puerto
  'https://user:pass@push.example/x',
  'https://user@push.example/x',
  'http://push.example/x',
  'ftp://push.example/x',
  'javascript:alert(1)',
  'https://push.example:8443/x',
  'https://push.example:80/x',
  'https://push.example:22/x',
  'https://127.0.0.1:6379/x',
  // literales privadas en todas las formas
  'https://127.0.0.1/x', 'https://2130706433/x', 'https://017700000001/x', 'https://0177.0.0.1/x',
  'https://0x7f000001/x', 'https://0x7f.0.0.1/x', 'https://127.1/x', 'https://127.0.1/x',
  'https://10.1.2.3/x', 'https://172.16.0.1/x', 'https://192.168.1.1/x', 'https://169.254.169.254/x',
  'https://100.64.0.1/x', 'https://0.0.0.0/x', 'https://0/x',
  'https://[::1]/x', 'https://[::]/x', 'https://[::ffff:127.0.0.1]/x', 'https://[::ffff:7f00:1]/x',
  'https://[fe80::1]/x', 'https://[fd00::1]/x', 'https://[::ffff:169.254.169.254]/x',
  'https://[64:ff9b::a9fe:a9fe]/x', 'https://[2002:a00:1::1]/x',
  // no es una URL
  '', 'no es una url', '//10.0.0.5/x', 'https://'
];

test('endpoints legítimos de los servicios push se aceptan', () => {
  for (const e of legit) assert.equal(pushEndpointError(e), null, e);
});

test('endpoints maliciosos o raros se rechazan', () => {
  for (const e of malicious) {
    assert.notEqual(pushEndpointError(e), null, e);
    assert.equal(pushEndpointHref(e), null, e);
  }
  assert.notEqual(pushEndpointError(null), null);
  assert.notEqual(pushEndpointError({ toString: () => 'https://push.example/x' }), null);
  assert.notEqual(pushEndpointError('https://push.example/' + 'a'.repeat(2100)), null);
});

test('un solo parser: para todo endpoint aceptado url.parse y WHATWG leen el mismo host, puerto y ruta', () => {
  const warn = process.emitWarning; process.emitWarning = () => {};   // url.parse está en desuso; es justo lo que usa web-push
  try {
    for (const e of legit) {
      const href = pushEndpointHref(e);
      assert.ok(href, e);
      const w = new URL(href), l = url.parse(href);
      assert.equal(l.hostname, w.hostname.replace(/^\[|\]$/g, ''), e);
      assert.equal(l.protocol, 'https:', e);
      assert.ok(l.port === null || l.port === '', e);
      assert.equal(l.path, w.pathname + w.search, e);
    }
    // y el caso del informe: los dos parsers discrepan en el crudo, pero ese crudo ya no pasa
    const raw = 'https://10.0.0.5;.evil.example/x';
    assert.notEqual(url.parse(raw).hostname, new URL(raw).hostname, 'el diferencial existe');
    assert.notEqual(pushEndpointError(raw), null);
  } finally { process.emitWarning = warn; }
});

test('el href que se entrega a web-push es el canónico, no el texto del cliente', () => {
  assert.equal(pushEndpointHref('https://FCM.GoogleAPIs.com:443/fcm/send/abc'), 'https://fcm.googleapis.com/fcm/send/abc');
  assert.equal(pushEndpointHref('https://a.example\\@10.0.0.5/x'), 'https://a.example/@10.0.0.5/x');
});

test('lista opcional de servicios push: exacto y *.sufijo', () => {
  const l = parsePushHosts('fcm.googleapis.com, *.notify.windows.com web.push.apple.com, malo;x');
  assert.deepEqual(l, ['fcm.googleapis.com', '*.notify.windows.com', 'web.push.apple.com']);
  for (const h of ['fcm.googleapis.com', 'wns2-par02p.notify.windows.com', 'web.push.apple.com']) assert.equal(pushHostAllowed(h, l), true, h);
  for (const h of ['evil.example', 'fcm.googleapis.com.evil.example', 'notify.windows.com', 'xnotify.windows.com', 'a.web.push.apple.com']) assert.equal(pushHostAllowed(h, l), false, h);
  assert.equal(pushHostAllowed('cualquiera.example', []), true);
});

test('al dar de alta se mira a dónde apunta el nombre (resolviendo) y se rechaza lo interno', async () => {
  const lk = list => async () => list;
  assert.equal(await pushEndpointResolveError('https://push.example/x', { lookup: lk([{ address: '8.8.8.8', family: 4 }]) }), null);
  for (const a of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '::1', '::ffff:10.0.0.5', 'fd00::1']) {
    assert.match(await pushEndpointResolveError('https://push.example/x', { lookup: lk([{ address: a, family: a.includes(':') ? 6 : 4 }]) }), /private address/, a);
  }
  // basta una dirección interna entre varias
  assert.match(await pushEndpointResolveError('https://push.example/x', { lookup: lk([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }]) }), /private address/);
  // un fallo o una espera larga de DNS no pierde la suscripción (manda el guardedLookup al conectar)
  assert.equal(await pushEndpointResolveError('https://push.example/x', { lookup: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } }), null);
  // El temporizador de net-guard es unref (en el servidor otros manejadores mantienen vivo el bucle);
  // aquí no hay otros, y sin este intervalo node:test cancela el fichero con «Promise resolution is
  // still pending but the event loop has already resolved» y deja 3 pruebas sin ejecutar.
  const mantener = setInterval(() => {}, 1000);
  try {
    assert.equal(await pushEndpointResolveError('https://push.example/x', { lookup: () => new Promise(() => {}), timeoutMs: 20 }), null);
  } finally { clearInterval(mantener); }
  // y lo ya malo se rechaza sin resolver
  let called = false;
  assert.notEqual(await pushEndpointResolveError('https://10.0.0.5;.evil.example/x', { lookup: async () => { called = true; return []; } }), null);
  assert.equal(called, false);
});

/* ---- servidor real ---- */
const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const session = (() => {
  const payload = `u_test_1:${Date.now() + 86400000}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
})();
const cookie = { Cookie: `gymsid=${session}` };
const keys = {
  p256dh: crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' }).subarray(-65).toString('base64url'),
  auth: crypto.randomBytes(16).toString('base64url')
};
async function startServer(t, subs = []) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-push-ssrf-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [{ id: 'u_test_1', name: 'One', created: new Date().toISOString() }], creds: [], subs, invites: []
  }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost' }
  });
  const h = { dataDir, log: '' };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  h.subscribe = endpoint => fetch(`${h.api}/api/push/subscribe`, {
    method: 'POST', headers: { ...cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: { endpoint, keys } })
  });
  return h;
}

test('el servidor rechaza al dar de alta el caso del informe, otros puertos y nombres que resuelven a dentro', async t => {
  const h = await startServer(t);
  for (const ep of ['https://10.0.0.5;.evil.example/x', 'https://push.example:8443/x', 'https://2130706433/x', 'https://localhost/x']) {
    assert.equal((await h.subscribe(ep)).status, 400, ep);
  }
  assert.equal((await h.subscribe('https://push.example/x')).status, 200);
});

test('al enviar se vuelve a juzgar: una fila ya guardada con el caso del informe no se conecta y se borra', async t => {
  const bad = 'https://127.0.0.1;.evil.example/x';
  const h = await startServer(t, [{ userId: 'u_test_1', endpoint: bad, keys, created: new Date().toISOString() }]);
  const r = await fetch(`${h.api}/api/push/test`, { method: 'POST', headers: cookie });
  assert.equal(r.status, 200);
  assert.match(h.log, /push endpoint refused u_test_1 endpoint host is not valid/);
  const db = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  assert.equal(db.subs.length, 0);
});
