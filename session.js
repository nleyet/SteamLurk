'use strict';
// session.js : session dans un cookie signé (HMAC). Aucun stockage serveur : marche sur plusieurs instances Vercel.

const crypto = require('crypto');

const DUREE_SESSION = 4 * 60 * 60 * 1000;
const DUREE_STATE = 10 * 60 * 1000;
const STEAMID_RE = /^7656119\d{10}$/;

const signature = (usage, corps) =>
  crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`${usage}.${corps}`).digest('base64url');

function signer(usage, donnees, dureeMs) {
  const corps = Buffer.from(JSON.stringify({ ...donnees, exp: Date.now() + dureeMs })).toString('base64url');
  return `${corps}.${signature(usage, corps)}`;
}

function verifier(usage, jeton) {
  if (typeof jeton !== 'string' || jeton.length > 1000) return null;
  const [corps, sig, reste] = jeton.split('.');
  if (!corps || !sig || reste !== undefined) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(signature(usage, corps));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(corps, 'base64url').toString());
    return d && d.exp > Date.now() ? d : null;
  } catch {
    return null;
  }
}

function lireCookie(req, nom) {
  for (const morceau of String(req.headers.cookie || '').split(';')) {
    const i = morceau.indexOf('=');
    if (i > 0 && morceau.slice(0, i).trim() === nom) return morceau.slice(i + 1).trim();
  }
  return null;
}

function creerSessions({ https }) {
  const options = { httpOnly: true, secure: https, sameSite: 'lax', path: '/' };
  return {
    ouvrir(res, steamid) {
      res.cookie('sl_session', signer('session', { id: steamid }, DUREE_SESSION), { ...options, maxAge: DUREE_SESSION });
    },
    fermer(res) { res.clearCookie('sl_session', options); },
    // Met req.steamid ; prolonge le cookie quand il est à moitié usé
    middleware(req, res, next) {
      const d = verifier('session', lireCookie(req, 'sl_session'));
      req.steamid = d && STEAMID_RE.test(d.id) ? d.id : null;
      if (req.steamid && d.exp - Date.now() < DUREE_SESSION / 2) this.ouvrir(res, req.steamid);
      next();
    },
    poserState(res) {
      const state = crypto.randomBytes(16).toString('hex');
      res.cookie('sl_state', signer('state', { state }, DUREE_STATE), { ...options, maxAge: DUREE_STATE });
      return state;
    },
    prendreState(req, res) {
      const d = verifier('state', lireCookie(req, 'sl_state'));
      res.clearCookie('sl_state', options);
      return typeof d?.state === 'string' ? d.state : null;
    },
  };
}

module.exports = { creerSessions, signer, verifier };
