'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const racine = path.join(__dirname, '..');
const B = 'http://127.0.0.1:3399';

test('après une mise en ligne, un ancien visiteur reçoit la nouvelle page', { skip: !fs.existsSync(path.join(racine, 'public/index.html')) && 'lancer npm run build avant' }, async (t) => {
  const p = spawn(process.execPath, ['server.js'], { cwd: racine, env: { ...process.env, PORT: '3399', STEAM_API_KEY: 'x', SESSION_SECRET: 'x', BASE_URL: 'http://localhost:3399' }, stdio: 'ignore' });
  t.after(() => p.kill());
  let r;
  for (let i = 0; i < 50 && !r; i++) r = await fetch(B).catch(() => new Promise((ok) => setTimeout(ok, 100)));
  const html = await r.text();
  assert.strictEqual(r.headers.get('etag'), null);
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
  const st = fs.statSync(path.join(racine, 'public/index.html'));
  const ancien = { 'If-None-Match': `W/"${st.size.toString(16)}-${st.mtime.getTime().toString(16)}"`, 'If-Modified-Since': st.mtime.toUTCString() };
  assert.strictEqual((await fetch(B, { headers: ancien })).status, 200);
  const js = html.match(/\/assets\/[^"]+\.js/)[0];
  const a = await fetch(B + js);
  assert.strictEqual(a.status, 200);
  assert.match(a.headers.get('cache-control'), /immutable/);
  assert.strictEqual((await fetch(B + '/assets/disparu.js')).status, 404);
});
