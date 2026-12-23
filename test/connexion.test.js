'use strict';
// Connexion Steam : un vrai serveur, et un faux Steam qui confirme ou refuse la signature.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { J } = require('./faux-steam');

const PORT = '3398';
const B = `http://127.0.0.1:${PORT}`;
const SITE = `http://localhost:${PORT}`;
const NS = 'http://specs.openid.net/auth/2.0';
const LOGIN = 'https://steamcommunity.com/openid/login';
const ID = 'https://steamcommunity.com/openid/id/';

let serveur;
let journal = '';
test.before(async () => {
  serveur = spawn(process.execPath, ['-r', './test/faux-steam.js', 'server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT, STEAM_API_KEY: 'x', SESSION_SECRET: 'secret de test', BASE_URL: SITE, BEHIND_PROXY: '1', STEAMLURK_FAUX_STEAM: '1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  serveur.stderr.on('data', (d) => { journal += d; });
  for (let i = 0; i < 100; i++) {
    if (await fetch(B + '/api/me').catch(() => null)) return;
    await new Promise((ok) => { setTimeout(ok, 100); });
  }
  throw new Error('le serveur ne démarre pas : ' + journal);
});
test.after(() => serveur?.kill());

let ip = 0; // une adresse par visiteur : la limite de tentatives ne mélange pas les cas
const visiteur = () => {
  const adresse = `10.0.0.${++ip}`;
  const cookies = new Map();
  return {
    cookies,
    async aller(chemin, opts = {}) {
      const r = await fetch(B + chemin, { redirect: 'manual', ...opts, headers: { 'X-Forwarded-For': adresse, Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...opts.headers } });
      for (const c of r.headers.getSetCookie()) {
        const [, nom, valeur] = /^([^=]+)=([^;]*)/.exec(c);
        if (valeur) cookies.set(nom, valeur); else cookies.delete(nom);
      }
      return r;
    },
  };
};

// Départ vers Steam, puis ce que Steam renvoie quand tout va bien
async function partir(v, salon = '') {
  const r = await v.aller('/auth/steam' + salon);
  assert.strictEqual(r.status, 302);
  const vers = new URL(r.headers.get('location'));
  const retour = vers.searchParams.get('openid.return_to');
  return {
    vers, reponse: r,
    params: {
      state: new URL(retour).searchParams.get('state'),
      'openid.ns': NS, 'openid.mode': 'id_res', 'openid.op_endpoint': LOGIN,
      'openid.claimed_id': ID + J(1), 'openid.identity': ID + J(1), 'openid.return_to': retour,
      'openid.response_nonce': new Date().toISOString().slice(0, 19) + 'Zabc', 'openid.assoc_handle': '1234567890',
      'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle', 'openid.sig': 'bonne',
    },
  };
}
const revenir = (v, params) => v.aller('/auth/steam/return?' + new URLSearchParams(params));
const ilYA = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 19) + 'Zabc';

async function refuse(v, params, raison) {
  const avant = journal.length;
  const r = await revenir(v, params);
  assert.strictEqual(r.status, 302);
  assert.strictEqual(r.headers.get('location'), '/?erreur=login');
  assert(!v.cookies.has('sl_session'), 'session ouverte malgré le refus');
  for (let i = 0; i < 50 && !journal.slice(avant).includes('\n'); i++) await new Promise((ok) => { setTimeout(ok, 10); });
  assert.strictEqual(journal.slice(avant).trim(), `[auth] connexion refusée : ${raison}`); // la bonne vérification, et aucun SteamID
}

test('connexion valide : bonne adresse Steam, session ouverte, cookies protégés', async () => {
  const v = visiteur();
  const { vers, reponse, params } = await partir(v);
  assert.strictEqual(vers.origin + vers.pathname, LOGIN);
  assert.strictEqual(vers.searchParams.get('openid.realm'), SITE);
  assert.match(params.state, /^[0-9a-f]{32}$/);
  const r = await revenir(v, params);
  assert.strictEqual(r.headers.get('location'), '/');
  for (const c of [...reponse.headers.getSetCookie(), ...r.headers.getSetCookie()]) assert.match(c, /HttpOnly.*SameSite=Lax/);
  const moi = await (await v.aller('/api/me')).json();
  assert.strictEqual(moi.pseudo, 'Alice');
  assert(!JSON.stringify(moi).includes(J(1)), 'SteamID envoyé au navigateur');
});

test('invitation : on revient dans le salon demandé, jamais ailleurs', async () => {
  const v = visiteur();
  assert.strictEqual((await revenir(v, (await partir(v, '?salon=ABCDEF')).params)).headers.get('location'), '/?salon=ABCDEF');
  const w = visiteur();
  assert.strictEqual((await revenir(w, (await partir(w, '?salon=//pirate.example')).params)).headers.get('location'), '/');
});

const FAUX = {
  'state d\'un autre visiteur': ['state', { state: 'a'.repeat(32) }],
  'state absent': ['state', { state: '' }],
  'autre protocole': ['ns', { 'openid.ns': 'http://openid.net/signon/1.1' }],
  'connexion annulée': ['mode', { 'openid.mode': 'cancel' }],
  'autre fournisseur': ['endpoint', { 'openid.op_endpoint': 'https://pirate.example/openid/login' }],
  'retour prévu pour un autre site': ['return_to', { 'openid.return_to': 'https://pirate.example/auth/steam/return' }],
  'identité non signée': ['signed', { 'openid.signed': 'op_endpoint,identity,return_to,response_nonce,assoc_handle' }],
  'deux identités différentes': ['identity', { 'openid.identity': ID + J(2) }],
  'identité d\'un autre site': ['claimed_id', Object.fromEntries(['claimed_id', 'identity'].map((k) => ['openid.' + k, 'https://steamcommunity.com.pirate.example/openid/id/' + J(1)]))],
  'SteamID suivi d\'autre chose': ['claimed_id', Object.fromEntries(['claimed_id', 'identity'].map((k) => ['openid.' + k, ID + J(1) + '/x']))],
  'réponse trop ancienne': ['nonce', { 'openid.response_nonce': ilYA(6 * 60e3) }],
  'réponse datée du futur': ['nonce', { 'openid.response_nonce': ilYA(-6 * 60e3) }],
  'réponse sans date': ['nonce', { 'openid.response_nonce': 'abc' }],
  'signature refusée par Steam': ['signature', { 'openid.sig': 'fausse' }],
  'Steam en panne': ['exception', { 'openid.sig': 'panne' }],
};
test('retours falsifiés ou invalides : refusés', async (t) => {
  for (const [nom, [raison, change]] of Object.entries(FAUX)) {
    await t.test(nom, async () => {
      const v = visiteur();
      await refuse(v, { ...(await partir(v)).params, ...change }, raison);
    });
  }
});

test('un retour ne sert qu\'une fois, et seulement dans le navigateur de départ', async () => {
  const v = visiteur();
  const { params } = await partir(v);
  await refuse(visiteur(), params, 'state');
  assert.strictEqual((await revenir(v, params)).headers.get('location'), '/');
  v.cookies.delete('sl_session');
  await refuse(v, params, 'state');
});

test('paramètre envoyé en double : refusé', async () => {
  const v = visiteur();
  const l = Object.entries((await partir(v)).params);
  await refuse(v, [...l, ['openid.claimed_id', ID + J(2)]], 'identity');
});

test('session falsifiée, action venue d\'un autre site, trop de tentatives', async () => {
  const v = visiteur();
  await revenir(v, (await partir(v)).params);
  const vraie = v.cookies.get('sl_session');
  const poster = (origin) => v.aller('/api/salon', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', Origin: origin } });
  assert.strictEqual((await poster('https://pirate.example')).status, 403);
  assert.strictEqual((await poster(SITE)).status, 200);
  const [corps, sig] = vraie.split('.');
  const autre = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corps, 'base64url')), id: J(2) })).toString('base64url');
  v.cookies.set('sl_session', `${autre}.${sig}`);
  assert.strictEqual((await v.aller('/api/me')).status, 401);

  const w = visiteur();
  for (let i = 0; i < 20; i++) assert.strictEqual((await w.aller('/auth/steam')).status, 302);
  assert.strictEqual((await w.aller('/auth/steam')).status, 429);
});
