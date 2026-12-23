'use strict';
// Attente côté serveur : en partie, « etat » garde la requête ouverte tant que la vue du joueur ne change pas.
const test = require('node:test');
const assert = require('node:assert');
const { installer, J } = require('./faux-steam');
installer();
const steam = require('../steam');
const { stockageMemoire } = require('../stockage');
const { creerSalons } = require('../rooms');

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const chrono = async (p) => { const t = Date.now(); const v = await p; return { v, ms: Date.now() - t }; };

// Une partie à n joueurs, l'heure réelle décalable, et le compte des commandes envoyées au stockage
async function partie(n = 3, nbServeurs = 1, duree = 15) {
  const brut = stockageMemoire();
  const h = { decalage: 0, lectures: 0, ecritures: 0 };
  const stockage = {
    ...brut,
    lireSalon: (...a) => { h.lectures++; return brut.lireSalon(...a); },
    ecrireSalon: (...a) => { h.ecritures++; return brut.ecrireSalon(...a); },
  };
  h.brut = brut;
  h.serveurs = Array.from({ length: nbServeurs }, () => creerSalons({ stockage, steam, maintenant: () => Date.now() + h.decalage }));
  const [S] = h.serveurs;
  h.code = (await S.creer(J(1))).code;
  for (let i = 2; i <= n; i++) await S.rejoindre(J(i), h.code);
  await S.regler(J(1), h.code, { duree });
  h.v = await S.lancer(J(1), h.code);
  h.rep = h.v.question.type === 'number' ? '1' : h.v.question.multi ? [h.v.question.options[0].id] : h.v.question.options[0].id;
  h.marque = async (i, srv = S) => (await srv.etat(J(i), h.code)).marque;
  h.S = S;
  return h;
}

test('la réponse d\'un joueur est annoncée tout de suite à ceux qui attendent', async () => {
  const { S, code, marque, rep } = await partie();
  const attente = chrono(S.etat(J(2), code, await marque(2)));
  await pause(300);
  await S.repondre(J(1), code, 1, rep);
  const { v, ms } = await attente;
  assert.strictEqual(v.ontRepondu.length, 1);
  assert(ms >= 290 && ms < 450, `${ms} ms`);
});

test('une réponse reçue par un autre serveur est annoncée en 1 s au plus', async () => {
  const { serveurs: [A, B], code, marque, rep } = await partie(3, 2);
  const attente = chrono(A.etat(J(2), code, await marque(2, A)));
  await pause(100);
  await B.repondre(J(1), code, 1, rep);
  const { v, ms } = await attente;
  assert.strictEqual(v.ontRepondu.length, 1);
  assert(ms < 1200, `${ms} ms`);
});

test('révélation et question suivante arrivent à l\'heure, à tous en même temps', async () => {
  const h = await partie();
  const m = await Promise.all([1, 2, 3].map((i) => h.marque(i)));
  h.decalage += 14700; // le chrono (15 s) puis la marge réseau (1 s) se terminent dans 1,3 s
  let r = await Promise.all([1, 2, 3].map((i) => chrono(h.S.etat(J(i), h.code, m[i - 1]))));
  for (const { v, ms } of r) { assert.strictEqual(v.etat, 'revelation'); assert(ms > 1000 && ms < 1450, `${ms} ms`); }
  h.decalage += 5700;
  r = await Promise.all(r.map(({ v }, i) => chrono(h.S.etat(J(i + 1), h.code, v.marque))));
  for (const { v, ms } of r) { assert.strictEqual(v.question.num, 2); assert(ms < 450, `${ms} ms`); assert(v.restant > 14900); }
});

test('sans changement : réponse au bout de 6 s, une seule lecture par seconde pour tout le salon', async () => {
  const h = await partie(4);
  const m = await Promise.all([1, 2, 3, 4].map((i) => h.marque(i)));
  h.lectures = h.ecritures = 0;
  const r = await Promise.all(m.map((x, i) => chrono(h.S.etat(J(i + 1), h.code, x))));
  for (const [i, { v, ms }] of r.entries()) { assert.strictEqual(v.marque, m[i]); assert(ms > 5900 && ms < 6300, `${ms} ms`); assert(v.restant < 9300); }
  assert(h.lectures <= 7, `${h.lectures} lectures`);
  assert(h.ecritures <= 1, `${h.ecritures} écritures`);
});

test('sans marque, avec une marque périmée ou au salon : réponse immédiate', async () => {
  const { S, code, marque, rep } = await partie();
  const vieille = await marque(2);
  await S.repondre(J(1), code, 1, rep);
  for (const x of [undefined, vieille, 'nimporte']) assert((await chrono(S.etat(J(2), code, x))).ms < 100);
  const { code: autre, marque: m } = await S.creer(J(4));
  assert((await chrono(S.etat(J(4), autre, m))).ms < 100);
});

test('un joueur exclu ou qui part ne reste pas en attente ; les autres voient son départ', async () => {
  const { S, code, marque, v } = await partie();
  const pid = v.joueurs[2].pid;
  const parti = assert.rejects(S.etat(J(3), code, await marque(3)), (e) => e.code === 'introuvable');
  const reste = chrono(S.etat(J(2), code, await marque(2)));
  await pause(50);
  await S.exclure(J(1), code, pid);
  await parti;
  assert.strictEqual((await reste).v.joueurs.length, 2);
});

test('navigateur fermé : l\'attente s\'arrête, et le joueur compte comme absent après 25 s sans nouvelles', async () => {
  const h = await partie(3, 1, 30);
  const c = new AbortController();
  const attente = h.S.etat(J(3), h.code, await h.marque(3), c.signal);
  c.abort();
  assert.strictEqual(await attente, null);
  h.decalage += 14000;
  await h.S.repondre(J(1), h.code, 1, h.rep);
  await h.S.repondre(J(2), h.code, 1, h.rep);
  assert.strictEqual((await h.S.etat(J(1), h.code)).etat, 'question'); // J3 encore attendu
  h.decalage += 11500;
  assert.strictEqual((await h.S.etat(J(1), h.code)).etat, 'revelation');
});

test('stockage en panne pendant l\'attente : l\'erreur remonte au navigateur', async () => {
  const h = await partie();
  const m = await h.marque(1);
  const attente = assert.rejects(h.S.etat(J(1), h.code, m), /panne/);
  h.brut.lireSalon = async () => { throw new Error('panne'); };
  await attente;
});
