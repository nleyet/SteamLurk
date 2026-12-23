'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { installer, J } = require('./faux-steam');
installer();
const steam = require('../steam');
const { stockageMemoire, stockageRedis, choisirStockage } = require('../stockage');
const { creerSalons } = require('../rooms');
const { IDS_THEMES } = require('../questions');

// Vrai protocole REST d'Upstash devant un Redis simulé qui exécute le script Lua
async function redisSimule(t) {
  const Redis = require('ioredis-mock');
  const r = new Redis();
  const serveur = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    try {
      const [cmd, ...args] = JSON.parse(b);
      assert.strictEqual(req.headers.authorization, 'Bearer jeton');
      res.end(JSON.stringify({ result: await r[cmd.toLowerCase()](...args) }));
    } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message })); }
  });
  await new Promise((ok) => { serveur.listen(0, '127.0.0.1', ok); });
  t.after(() => { serveur.close(); serveur.closeAllConnections(); r.disconnect(); });
  return stockageRedis(`http://127.0.0.1:${serveur.address().port}`, 'jeton');
}

const refuse = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code || e.stack} au lieu de ${code}`));

for (const [nom, creer] of [['mémoire', async () => stockageMemoire()], ['redis', redisSimule]]) {
  test(`partie complète à 4 sur 3 serveurs différents (${nom})`, async (t) => {
    const stockage = await creer(t);
    let heure = Date.now();
    const serveurs = [1, 2, 3].map(() => creerSalons({ stockage, steam, maintenant: () => heure }));
    let tour = 0;
    const srv = () => serveurs[tour++ % 3]; // chaque requête tombe sur un autre serveur
    const [a, b, c, d] = [1, 2, 3, 4].map(J);

    const { code } = await srv().creer(a);
    await Promise.all([b, c, d].map((x) => srv().rejoindre(x, code)));
    let v = await srv().etat(b, code);
    assert.strictEqual(v.joueurs.length, 4);
    assert.strictEqual(v.joueurs.find((j) => j.name === 'Dan').prive, true);
    await refuse(srv().lancer(b, code), 'pas_hote');
    await refuse(srv().etat(J(5), code), 'introuvable');

    v = await srv().lancer(a, code);
    assert.strictEqual(v.etat, 'question');
    await refuse(srv().rejoindre(J(5), code), 'en_cours');

    let nb = 0;
    while (v.etat !== 'fin') {
      assert.strictEqual(v.etat, 'question');
      nb++;
      const { question: q } = v;
      assert.strictEqual(q.num, nb);
      assert(!v.revelation && !JSON.stringify(v).includes('7656119'), 'fuite');
      const rep = q.type === 'number' ? '42' : q.multi ? [q.options[0].id] : q.options[0].id;
      if (nb === 2) { // personne ne répond : le chrono tranche
        heure += 21500;
      } else {
        await Promise.all([a, b, c, d].map((x) => srv().repondre(x, code, q.num, rep))); // tous en même temps
        await refuse(srv().repondre(a, code, q.num, rep), 'trop_tard');
      }
      const vues = await Promise.all([a, b, c, d].map((x) => srv().etat(x, code)));
      for (const x of vues) { assert.strictEqual(x.etat, 'revelation'); assert(x.revelation.stats.length); }
      if (nb !== 2) assert.strictEqual(vues[0].revelation.reponses.length, 4, 'réponse perdue');
      heure += 8000;
      await Promise.all([a, b, c, d].map((x) => srv().etat(x, code)));
      v = await srv().etat(a, code);
    }
    assert.strictEqual(nb, 15);
    assert(v.joueurs.every((j) => j.score >= 0 && j.score <= 15000));
    v = await srv().lancer(a, code); // revanche
    assert.strictEqual(v.question.num, 1);
    assert(v.joueurs.every((j) => j.score === 0));
  });
}

test('départs : hôte remplacé, partie continue, puis se termine à 1', async () => {
  let heure = Date.now();
  const S = creerSalons({ stockage: stockageMemoire(), steam, maintenant: () => heure });
  const { code } = await S.creer(J(1));
  await S.rejoindre(J(2), code);
  await S.rejoindre(J(3), code);
  await S.lancer(J(1), code);
  await S.quitter(J(1), code);
  let v = await S.etat(J(2), code);
  assert.strictEqual(v.hote, v.moi);
  for (let k = 0; k < 80 && v.etat !== 'fin'; k++) {
    assert(!JSON.stringify(v).includes('Alice'), 'le joueur parti est encore cité');
    heure += 9000;
    await S.etat(J(3), code);
    v = await S.etat(J(2), code);
  }
  assert.strictEqual(v.etat, 'fin');
  heure += 30000;
  await S.etat(J(3), code);
  await S.etat(J(2), code);
  await S.lancer(J(2), code);
  await S.quitter(J(3), code);
  assert.strictEqual((await S.etat(J(2), code)).etat, 'fin');
  await S.quitter(J(2), code);
  await refuse(S.etat(J(2), code), 'introuvable');
});

test('absent : on ne l\'attend pas ; exclu : ne revient pas ; accord bans : il faut tout le monde', async () => {
  let heure = Date.now();
  const S = creerSalons({ stockage: stockageMemoire(), steam, maintenant: () => heure });
  const { code } = await S.creer(J(1));
  await S.rejoindre(J(2), code);
  let v = await S.rejoindre(J(3), code);
  await S.exclure(J(1), code, v.moi);
  await refuse(S.rejoindre(J(3), code), 'introuvable');
  assert.strictEqual((await S.accorder(J(1), code, true)).accords.nombre, 1);
  v = await S.lancer(J(1), code);
  heure += 14000; await S.etat(J(1), code);
  heure += 2500; await S.etat(J(1), code);      // révélation
  heure += 12000; v = await S.etat(J(1), code); // question 2, J2 absent depuis 28 s
  assert.strictEqual(v.question.num, 2);
  const q = v.question;
  v = await S.repondre(J(1), code, 2, q.type === 'number' ? '1' : q.multi ? [q.options[0].id] : q.options[0].id);
  assert.strictEqual(v.etat, 'revelation');
  heure += 2 * 3600 * 1000;
  await refuse(S.etat(J(1), code), 'introuvable');
});

test('points : base, vitesse et ordre, comptés à la révélation', async () => {
  let heure = Date.now();
  const stockage = stockageMemoire();
  const S = creerSalons({ stockage, steam, maintenant: () => heure });
  const { code } = await S.creer(J(1));
  for (const n of [2, 3]) await S.rejoindre(J(n), code);
  await S.lancer(J(1), code);
  const { s } = await stockage.lireSalon(code);
  const { q } = s;
  const bonne = q.type === 'number' ? String(q.answer) : q.multi ? q.answers : q.answers[0];
  heure += 800;
  const v = await S.repondre(J(1), code, 1, bonne);
  assert.strictEqual(v.monTemps, 800);
  assert.strictEqual(v.revelation, undefined);
  heure += 7200; await S.repondre(J(2), code, 1, bonne);
  heure += 7500; // dans la marge réseau, chrono déjà à zéro
  const r = (await S.repondre(J(3), code, 1, bonne)).revelation.reponses;
  assert.deepStrictEqual(r.map((x) => x.points), [1000, 788, 615]);
  assert.deepStrictEqual((await S.etat(J(1), code)).joueurs.map((x) => x.score), [1000, 788, 615]);
  await refuse(S.capture(J(4), code, 1), 'introuvable'); // pas membre du salon
});

test('Steam en panne pour un joueur, ou hôte parti pendant la préparation : pas de salon bloqué', async () => {
  const stockage = stockageMemoire();
  let S;
  const lent = { ...steam, getPlayerData: async (id) => { if (id === J(3)) throw new Error('HTTP 500'); if (id === J(1)) await S.quitter(J(1), code); return steam.getPlayerData(id); } };
  S = creerSalons({ stockage, steam: lent });
  const { code } = await S.creer(J(1));
  for (const n of [2, 3, 4]) await S.rejoindre(J(n), code);
  await S.lancer(J(1), code);
  const v = await S.etat(J(2), code);
  assert.strictEqual(v.etat, 'question');
  assert.strictEqual(v.joueurs.length, 3);
});

test('réglages : l\'hôte choisit, hors partie, parmi les valeurs prévues', async () => {
  let heure = Date.now();
  const stockage = stockageMemoire();
  const S = creerSalons({ stockage, steam, maintenant: () => heure });
  const { code, reglages } = await S.creer(J(1));
  assert.deepStrictEqual([reglages.questions, reglages.duree], [15, 15]);
  await S.rejoindre(J(2), code);
  await S.rejoindre(J(3), code);
  await refuse(S.regler(J(2), code, { questions: 5 }), 'pas_hote');
  for (const x of [{ questions: 7 }, { questions: '5' }, { questions: 1000 }, { duree: 0 }, { duree: null }, { questions: 5, duree: 1 }]) await refuse(S.regler(J(1), code, x), 'format');
  await S.regler(J(1), code, { questions: 5 });
  await S.regler(J(1), code, { duree: 30 });
  let v = await S.etat(J(2), code);
  assert.deepStrictEqual([v.reglages.questions, v.reglages.duree], [5, 30]);

  v = await S.lancer(J(1), code);
  assert.deepStrictEqual([v.question.total, v.duree, v.restant], [5, 30000, 30000]);
  await refuse(S.regler(J(1), code, { questions: 10 }), 'en_cours');
  const { q } = (await stockage.lireSalon(code)).s;
  const bonne = q.type === 'number' ? String(q.answer) : q.multi ? q.answers : q.answers[0];
  heure += 20000; // au-delà des 15 s d'origine : la question est toujours ouverte
  for (const n of [2, 3]) await S.etat(J(n), code);
  v = await S.repondre(J(1), code, 1, bonne);
  assert.deepStrictEqual([v.etat, v.monTemps], ['question', 20000]);
  heure += 10000; // chrono à zéro : 25 points de vitesse, comme avec 15 s
  await S.repondre(J(2), code, 1, bonne);
  v = await S.repondre(J(3), code, 1, bonne);
  assert.strictEqual(v.revelation.reponses[1].vitesse, 25);
  let nb = 1;
  while (v.etat !== 'fin') {
    heure += v.etat === 'question' ? 31100 : 6100;
    for (const n of [2, 3, 1]) v = await S.etat(J(n), code);
    if (v.question) nb = v.question.num;
  }
  assert.strictEqual(nb, 5);
  assert.strictEqual(v.reglages.questions, 5); // gardé pour la revanche

  const lu = await stockage.lireSalon(code); // salon créé avant cette version
  delete lu.s.reglages;
  await stockage.ecrireSalon(code, lu.v, lu.s, 1e6);
  assert.strictEqual((await S.etat(J(1), code)).reglages.questions, 15);
});

test('thèmes : l\'hôte bannit, les autres le voient, et la partie en tient compte', async () => {
  const stockage = stockageMemoire();
  const S = creerSalons({ stockage, steam });
  const { code } = await S.creer(J(1));
  await S.rejoindre(J(2), code);
  await refuse(S.regler(J(2), code, { exclus: ['kills'] }), 'pas_hote');
  for (const x of ['kills', ['inconnu'], ['bans'], [['kills']], null]) await refuse(S.regler(J(1), code, { exclus: x }), 'format');
  await refuse(S.regler(J(1), code, { exclus: IDS_THEMES }), 'aucun_theme');
  await S.regler(J(1), code, { exclus: ['kills', 'evaluations', 'kills'] });
  await S.regler(J(1), code, { questions: 20 }); // un autre réglage ne touche pas aux thèmes
  assert.deepStrictEqual((await S.etat(J(2), code)).reglages.exclus, ['evaluations', 'kills']);
  await S.lancer(J(1), code);
  const qs = await stockage.lire('partie:' + (await stockage.lireSalon(code)).s.partie);
  assert.strictEqual(qs.length, 20);
  assert(!qs.some((q) => ['evaluations', 'kills'].includes(q.cat)));
});

test('thèmes trop limités pour ces joueurs : retour au salon avec l\'explication', async () => {
  const S = creerSalons({ stockage: stockageMemoire(), steam });
  const { code } = await S.creer(J(4)); // profil privé
  await S.rejoindre(J(1), code);
  await S.regler(J(4), code, { exclus: IDS_THEMES.filter((x) => x !== 'kills') });
  const v = await S.lancer(J(4), code);
  assert.deepStrictEqual([v.etat, v.erreur], ['lobby', 'themes']);
});

test('choix du stockage', () => {
  assert.strictEqual(choisirStockage({}).type, 'memoire');
  assert.strictEqual(choisirStockage({ VERCEL: '1' }), null);
  assert.strictEqual(choisirStockage({ VERCEL: '1', KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 'y' }).type, 'redis');
});
