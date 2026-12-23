require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const steam = require('./steam');
const { creerSessions } = require('./session');
const { choisirStockage } = require('./stockage');
const { creerSalons, Refus } = require('./rooms');
const { LANGUES, enLangue } = require('./langues');

// ───────── Configuration ─────────
const IS_PROD_ENV = process.env.NODE_ENV === 'production';
const CONFIGURE = !!(process.env.STEAM_API_KEY && process.env.SESSION_SECRET && (!IS_PROD_ENV || process.env.BASE_URL));
if (!CONFIGURE) {
  console.error('STEAM_API_KEY, SESSION_SECRET ou BASE_URL manquant');
  if (!process.env.VERCEL) process.exit(1); // sur Vercel (aperçu d'une branche), la page s'affiche et explique
}

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const STEAM_OPENID = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IS_HTTPS = BASE_URL.startsWith('https://');
const RETURN_PATH = '/auth/steam/return';

const ORIGINE = new URL(BASE_URL).origin;

const app = express();
if (process.env.BEHIND_PROXY === '1') app.set('trust proxy', 1); // uniquement derrière un proxy (Render, Vercel…)
app.disable('x-powered-by');

// ───────── En-têtes de sécurité (CSP, anti-clickjacking…) ─────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      imgSrc: ["'self'", 'data:', 'https://*.steamstatic.com'],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: IS_HTTPS ? [] : null,
    },
  },
}));

// Sur Vercel, tous les fichiers ont la même date : l'ETag d'Express (taille + date) ne change pas d'une version à l'autre,
// et le navigateur gardait l'ancienne page (écran blanc). La page n'est donc jamais mise en cache ;
// les fichiers de /assets ont une empreinte dans leur nom et peuvent l'être pour toujours.
const PUBLIC = path.join(__dirname, 'public');
app.use('/assets', express.static(path.join(PUBLIC, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(PUBLIC, { etag: false, lastModified: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));
if (!CONFIGURE) app.use((_req, res) => res.status(503).json({ erreur: 'config' }));

// ───────── Sessions : cookie signé, rien à stocker côté serveur ─────────
const sessions = creerSessions({ https: IS_HTTPS });
app.use((req, res, next) => sessions.middleware(req, res, next));

// ───────── Limites de requêtes ─────────
// Par compte quand on est connecté : plusieurs potes peuvent partager la même box
const parJoueur = (req) => req.steamid || ipKeyGenerator(req.ip || '');
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, keyGenerator: parJoueur });
const actionLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, keyGenerator: parJoueur });
const etatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 200, keyGenerator: parJoueur });

// ───────── 1) Redirection vers Steam (avec "state" anti-CSRF) ─────────
const CODE_RE = /^[A-HJ-NP-Z]{6}$/;
const OPTIONS_INVITATION = { httpOnly: true, secure: IS_HTTPS, sameSite: 'lax', path: '/' };
// Lien d'invitation : on revient dans le bon salon après la connexion
function salonDemande(req, res) {
  const code = /(?:^|;\s*)sl_salon=([A-Z]{6})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  res.clearCookie('sl_salon', OPTIONS_INVITATION);
  return code && CODE_RE.test(code) ? `/?salon=${code}` : '/';
}

app.get('/auth/steam', authLimiter, (req, res) => {
  if (CODE_RE.test(req.query.salon)) res.cookie('sl_salon', req.query.salon, { ...OPTIONS_INVITATION, maxAge: 10 * 60 * 1000 });
  const state = sessions.poserState(res);

  const params = new URLSearchParams({
    'openid.ns': OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${BASE_URL}${RETURN_PATH}?state=${state}`,
    'openid.realm': BASE_URL,
    'openid.identity': `${OPENID_NS}/identifier_select`,
    'openid.claimed_id': `${OPENID_NS}/identifier_select`,
  });
  res.redirect(`${STEAM_OPENID}?${params}`);
});

// ───────── 2) Retour de Steam : vérifications complètes ─────────
const REQUIRED_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle'];

app.get(RETURN_PATH, authLimiter, async (req, res) => {
  const fail = (why) => {
    console.warn(`[auth] connexion refusée : ${why}`); // aucun SteamID dans les logs
    res.redirect('/?erreur=login');
  };

  try {
    const q = req.query;
    const str = (k) => (typeof q[k] === 'string' ? q[k] : '');

    // State à usage unique (anti-CSRF + anti-rejeu)
    const expected = sessions.prendreState(req, res);
    const got = str('state');
    if (!expected || got.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) return fail('state');

    if (str('openid.ns') !== OPENID_NS) return fail('ns');
    if (str('openid.mode') !== 'id_res') return fail('mode');
    if (str('openid.op_endpoint') !== STEAM_OPENID) return fail('endpoint');
    if (str('openid.return_to') !== `${BASE_URL}${RETURN_PATH}?state=${expected}`) return fail('return_to');

    const signed = str('openid.signed').split(',');
    if (!REQUIRED_SIGNED.every(f => signed.includes(f))) return fail('signed');

    const claimed = str('openid.claimed_id');
    if (str('openid.identity') !== claimed) return fail('identity');
    const match = claimed.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/);
    if (!match) return fail('claimed_id');

    // Nonce récent (< 5 min)
    const ts = Date.parse(str('openid.response_nonce').slice(0, 20));
    if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return fail('nonce');

    // Steam confirme lui-même la signature
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) {
      if (k.startsWith('openid.') && typeof v === 'string') body.append(k, v);
    }
    body.set('openid.mode', 'check_authentication');

    const r = await fetch(STEAM_OPENID, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok || !/^is_valid:true$/m.test(await r.text())) return fail('signature');

    sessions.ouvrir(res, match[1]);
    res.redirect(salonDemande(req, res));
  } catch (e) {
    fail(e.name === 'TimeoutError' ? 'timeout Steam' : 'exception');
  }
});

// ───────── 3) Infos du joueur connecté ─────────
app.get('/api/me', apiLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.steamid) return res.status(401).json({ connecte: false });
  try {
    const d = await steam.getProfil(req.steamid);
    res.json({ connecte: true, pseudo: d.name, avatar: d.avatar, nbJeux: d.nbJeux, profilPrive: d.private });
  } catch (e) {
    console.warn(`[api/me] ${e.message}`);
    res.status(502).json({ erreur: 'steam' });
  }
});

// ───────── 4) Salons ─────────
const stockage = choisirStockage();
if (!stockage) console.error('Redis manquant : ajoute une base Upstash Redis au projet Vercel (KV_REST_API_URL, KV_REST_API_TOKEN)');
const salons = stockage && creerSalons({ stockage, steam });

const STATUTS = { introuvable: 404, steam: 502, serveur: 503, stockage: 503 };
// Langue choisie sur le site (client/src/api.js), sinon celle du navigateur
const langueDe = (req) => req.acceptsLanguages(LANGUES) || LANGUES[0];
const salon = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.steamid) return res.status(401).json({ erreur: 'connexion' });
  if (!salons) return res.status(503).json({ erreur: 'stockage' });
  try {
    res.json(enLangue(await fn(req.steamid, req.body || {}, req), langueDe(req)) || { ok: true });
  } catch (e) {
    if (!(e instanceof Refus)) console.error('[salons]', e.message);
    const erreur = e instanceof Refus ? e.code : 'serveur';
    res.status(STATUTS[erreur] || 409).json({ erreur });
  }
};
const codeDe = (x) => (typeof x === 'string' ? x.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10) : '');

// Une action ne peut venir que de notre page (anti-CSRF, en plus de SameSite)
const memeSite = (req, res, next) => (req.headers.origin === ORIGINE ? next() : res.status(403).json({ erreur: 'origine' }));
const action = [actionLimiter, memeSite, express.json({ limit: '4kb' })];

// ?vu=marque : en partie, la réponse attend qu'il y ait du nouveau (6 s au plus). Page fermée : on arrête d'attendre
app.get('/api/salon/:code', etatLimiter, salon((id, _b, req) => {
  const depart = new AbortController();
  req.res.once('close', () => depart.abort());
  return salons.etat(id, codeDe(req.params.code), typeof req.query.vu === 'string' ? req.query.vu : undefined, depart.signal);
}));
app.get('/api/salon/:code/capture/:num', etatLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (!req.steamid || !salons) return res.sendStatus(404);
    const url = await salons.capture(req.steamid, codeDe(req.params.code), Number(req.params.num));
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return res.sendStatus(502);
    return res.type('jpg').send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    if (!(e instanceof Refus)) console.warn('[capture]', e.message);
    return res.sendStatus(e instanceof Refus ? 404 : 502);
  }
});
app.post('/api/salon', action, salon((id) => salons.creer(id)));
app.post('/api/salon/rejoindre', action, salon((id, b) => salons.rejoindre(id, codeDe(b.code))));
app.post('/api/salon/quitter', action, salon((id, b) => salons.quitter(id, codeDe(b.code))));
app.post('/api/salon/exclure', action, salon((id, b) => salons.exclure(id, codeDe(b.code), b.pid)));
app.post('/api/salon/accord', action, salon((id, b) => salons.accorder(id, codeDe(b.code), b.bans)));
app.post('/api/salon/regler', action, salon((id, b) => salons.regler(id, codeDe(b.code), { questions: b.questions, duree: b.duree, exclus: b.exclus })));
app.post('/api/salon/lancer', action, salon((id, b) => salons.lancer(id, codeDe(b.code))));
app.post('/api/salon/repondre', action, salon((id, b) => salons.repondre(id, codeDe(b.code), b.num, b.rep)));

// ───────── 5) Se déconnecter : quitte le salon et efface la session ─────────
app.post('/api/deconnexion', action, async (req, res) => {
  if (req.steamid && salons && req.body?.code) await salons.quitter(req.steamid, codeDe(req.body.code)).catch(() => {});
  sessions.fermer(res);
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ erreur: 'introuvable' }));
app.use((err, _req, res, _next) => {
  if (!err.status) console.error('[serveur]', err.message);
  res.status(err.status || 500).json({ erreur: 'format' });
});

// ───────── Démarrage ─────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Serveur lancé sur ${BASE_URL} (salons : ${stockage?.type || 'indisponibles'})`));
