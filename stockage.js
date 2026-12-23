'use strict';
// stockage.js : où vivent les salons.
// - Redis (Upstash, API REST) en ligne : tous les serveurs Vercel voient les mêmes salons.
// - Mémoire en local : rien à installer pour développer.
// Un salon a un numéro de version : on n'écrit que si personne n'a écrit entre-temps.

// KEYS[1] salon ; ARGV : version attendue ('0' = ne doit pas exister), nouvelle version, contenu ('' = supprimer), durée en ms
const ECRIRE = `
local v = redis.call('HGET', KEYS[1], 'v') or '0'
if v ~= ARGV[1] then return 0 end
if ARGV[3] == '' then redis.call('DEL', KEYS[1]) return 1 end
redis.call('HSET', KEYS[1], 'v', ARGV[2], 'd', ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[4])
return 1`;

const cleSalon = (code) => `sl:salon:${code}`;

function stockageRedis(url, jeton) {
  async function commande(...args) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(5000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.error) throw new Error('Redis : ' + (j?.error ? String(j.error).slice(0, 100) : 'HTTP ' + r.status));
    return j.result;
  }
  return {
    type: 'redis',
    async lireSalon(code) {
      const [v, d] = (await commande('HMGET', cleSalon(code), 'v', 'd')) || [];
      return d ? { v: Number(v), s: JSON.parse(d) } : null;
    },
    async ecrireSalon(code, v, s, ttl) {
      const r = await commande('EVAL', ECRIRE, 1, cleSalon(code), String(v), String(v + 1), s ? JSON.stringify(s) : '', String(Math.max(1, Math.round(ttl || 1))));
      return Number(r) === 1;
    },
    async mettre(cle, valeur, ttl) { await commande('SET', 'sl:' + cle, JSON.stringify(valeur), 'PX', String(Math.round(ttl))); },
    async lire(cle) { const d = await commande('GET', 'sl:' + cle); return d ? JSON.parse(d) : null; },
    async retirer(cle) { await commande('DEL', 'sl:' + cle); },
  };
}

function stockageMemoire() {
  const m = new Map(); // clé -> { v, d (JSON), exp }
  const vivant = (k) => {
    const e = m.get(k);
    if (e && e.exp <= Date.now()) { m.delete(k); return null; }
    return e || null;
  };
  setInterval(() => { for (const k of [...m.keys()]) vivant(k); }, 60 * 1000).unref();
  return {
    type: 'memoire',
    async lireSalon(code) { const e = vivant(cleSalon(code)); return e ? { v: e.v, s: JSON.parse(e.d) } : null; },
    async ecrireSalon(code, v, s, ttl) {
      const k = cleSalon(code);
      if ((vivant(k)?.v || 0) !== v) return false;
      if (s) m.set(k, { v: v + 1, d: JSON.stringify(s), exp: Date.now() + ttl }); else m.delete(k);
      return true;
    },
    async mettre(cle, valeur, ttl) { m.set(cle, { d: JSON.stringify(valeur), exp: Date.now() + ttl }); },
    async lire(cle) { const e = vivant(cle); return e ? JSON.parse(e.d) : null; },
    async retirer(cle) { m.delete(cle); },
  };
}

// null = en ligne sans Redis : les salons ne marcheraient qu'au hasard, on préfère le dire clairement
function choisirStockage(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const jeton = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && jeton) return stockageRedis(url, jeton);
  return env.VERCEL ? null : stockageMemoire();
}

module.exports = { choisirStockage, stockageRedis, stockageMemoire };
