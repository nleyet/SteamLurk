'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { installer, J } = require('./faux-steam');
installer();
const steam = require('../steam');
const Q = require('../questions');
const { LANGUES, t: texte, dans, enLangue, quantite } = require('../langues');

const donnees = (n = [1, 2, 3, 4]) => Promise.all(n.map(async (i) => { const d = await steam.getPlayerData(J(i)); return { ...d, pid: 'j' + i }; }));
const contexte = async (opts, n) => Q.prepareGame(await donnees(n), steam, opts);

test('chaque type de question sort une question valide et vérifiable', async () => {
  const ctx = await contexte({ bans: true });
  const jamais = [];
  for (const [cat, gens] of Object.entries(Q.CATEGORIES)) {
    for (const [gen, fn] of Object.entries(gens)) {
      let vues = 0;
      for (let k = 0; k < 150; k++) {
        const q = fn(ctx); // une exception ici fait échouer le test
        if (!q) continue;
        vues++;
        const ou = `${cat}.${gen} : ${q.text.fr}`;
        assert(!/undefined|NaN|null|Infinity/.test(JSON.stringify([q.text, q.reveal, q.options || [], q.answers || []])), ou + JSON.stringify(q));
        assert(!/JEU ADULTE|Studio Adulte|EVALUATION ADULTE/.test(JSON.stringify(q)), 'jeu adulte cité : ' + ou);
        assert(q.reveal.length, 'pas de stats : ' + ou);
        if (q.type === 'qcm') {
          const ids = q.options.map((o) => o.id);
          assert.strictEqual(new Set(ids).size, ids.length, 'choix en double : ' + ou);
          for (const l of LANGUES) assert.strictEqual(new Set(q.options.map((o) => dans(o.label, l))).size, ids.length, 'libellés en double : ' + ou);
          assert(q.answers.length && q.answers.every((a) => ids.includes(a)), 'réponse absente des choix : ' + ou);
          assert(q.multi || q.answers.length === 1, ou);
          assert.strictEqual(Q.scoreAnswer(q, Q.lireReponse(q, q.multi ? q.answers : q.answers[0])), 1000, ou);
        } else {
          assert.strictEqual(Q.scoreAnswer(q, Q.lireReponse(q, String(q.answer))), 1000, ou);
        }
      }
      if (!vues) jamais.push(gen);
    }
  }
  // Absents normaux avec ces données : personne sur Mac, pas de jeu prêté
  assert.deepStrictEqual(jamais.sort(), ['jeuPrete', 'quiMac'].sort());
});

test('les bonnes réponses sont les bonnes', async () => {
  const ctx = await contexte({ bans: true });
  const c = Q.CATEGORIES;
  const attendu = [
    [c.heures.marathonien, ['j1']], [c.bibliotheque.collectionneur, ['j1']], [c.activite.accro, ['j3']], [c.profil.veteran, ['j1']],
    [c.profil.petitNouveau, ['j3']], [c.profil.niveauMax, ['j1']], [c.amis.papillon, ['j1']], [c.amis.duoAncien, ['j1+j2']],
    [c.plateformes.nomade, ['j1']], [c.plateformes.quiLinux, ['j1', 'j3']], [c.bans.quiBanni, ['j2']], [c.succes.chasseur, ['j1']],
    [c.wishlist.jeuWishlist, ['g1091500']], [c.activite.enCeMoment, ['g440']],
    [c.wishlist.numeroUn, ['g1091500']], [c.profil.badgeFavori, ['g292030']], [c.genres.plusHeuresCoop, ['j3']],
  ];
  for (const [fn, rep] of attendu) {
    const q = fn(ctx);
    assert(q, fn.name);
    assert.deepStrictEqual([...q.answers].sort(), rep, q.text);
  }
  const cs = { ...ctx, kills: ctx.kills.filter((k) => k.appid === 730) }; // sur TF2, égalité voulue : pas de question
  assert.deepStrictEqual(c.kills.plusKills(cs).answers, ['j1']);
  assert.strictEqual(c.kills.plusKills({ ...ctx, kills: ctx.kills.filter((k) => k.appid === 440) }), null);
  assert.strictEqual(c.amis.anneeAmitie(await contexte({}, [1, 2])).answer, 2014);
});

test('coop, même écran et wishlist classée : bonnes réponses, rien quand Steam ne dit rien', async () => {
  const ctx = await contexte();
  const c = Q.CATEGORIES;
  const COOP = ['g550', 'g620', 'g105600', 'g413150', 'g252490', 'g1245620'];
  for (let k = 0; k < 60; k++) {
    const a = c.culture.jeuCoop(ctx);
    assert.deepStrictEqual(a.options.filter((o) => COOP.includes(o.id)).map((o) => o.id), a.answers);
    const b = c.culture.memeEcran(ctx);
    assert.deepStrictEqual(b.options.filter((o) => COOP.slice(0, 2).concat('g413150').includes(o.id)).map((o) => o.id), b.answers);
    const q = c.bibliotheque.coopCommun(ctx);
    if (!q) continue;
    const deux = ctx.players.filter((p) => q.joueurs.includes(p.id));
    assert.deepStrictEqual(q.options.filter((o) => deux.every((p) => p.games.has(Number(o.id.slice(1))))).map((o) => o.id), q.answers);
  }
  // Le Store ne donne pas les modes de jeu, wishlist jamais classée, badge Steam sans jeu
  const muet = { ...ctx, safe: new Map([...ctx.safe].map(([id, i]) => [id, { ...i, coop: null, memeEcran: null }])),
    players: ctx.players.map((p) => ({ ...p, badgeFavori: null, wishlist: p.wishlist?.map((w) => ({ ...w, rang: 0 })) })) };
  for (const fn of [c.culture.jeuCoop, c.culture.memeEcran, c.bibliotheque.coopCommun, c.genres.plusHeuresCoop, c.genres.pourcentCoop, c.wishlist.numeroUn, c.profil.badgeFavori]) assert(!fn(muet), fn.name);
});

test('évaluations : pseudos et nom du jeu masqués, HTML décodé', async () => {
  const ctx = await contexte();
  for (let k = 0; k < 200; k++) {
    const a = Q.CATEGORIES.evaluations.quiEvaluation(ctx);
    assert(!/alice|bob|chloé|<|&amp;|&#/i.test(a.citation.texte), a.citation.texte);
    const b = Q.CATEGORIES.evaluations.jeuEvaluation(ctx);
    if (b) assert(!a.citation.texte.includes('undefined'));
  }
  const [r] = steam.lireReviews('class="review_box"><a href="/recommended/620/"><img src="icon_thumbsDown.png"></a><div class="content">a<br>b <b>&lt;3</b> &quot;</div>');
  assert.deepStrictEqual(r, { appid: 620, pour: false, texte: 'a b <3 "' });
  assert.deepStrictEqual(steam.lireReviews('<html>page changée</html>'), []);
});

test('profil privé : jamais utilisé pour sa bibliothèque', async () => {
  const ctx = await contexte();
  for (const cat of ['heures', 'plateformes', 'bibliotheque', 'genres', 'kills', 'succes']) {
    for (const fn of Object.values(Q.CATEGORIES[cat])) for (let k = 0; k < 30; k++) assert(!JSON.stringify(fn(ctx) || '').includes('Dan'), cat);
  }
});

test('partie : 15 questions variées, sans fuite de réponse', async () => {
  const ctx = await contexte();
  for (let k = 0; k < 40; k++) {
    const qs = Q.generateQuestions(ctx, 15);
    assert.strictEqual(qs.length, 15);
    assert.strictEqual(new Set(qs.map((q) => q.cle)).size, 15);
    assert(qs.filter((q) => q.gen === 'quiEvaluation').length >= 2);
    assert(!qs.some((q) => q.cat === 'bans'), 'question sur les bans sans accord');
    for (const q of qs) {
      const pub = JSON.stringify(Q.toPublic(q));
      assert(!/answer|reveal|stats|7656119/.test(pub), pub);
      assert(!JSON.stringify(Q.toReveal(q)).includes('7656119'));
    }
    const suite = Q.generateQuestions(ctx, 15, qs.map((q) => q.cle));
    assert(!suite.some((q) => qs.some((x) => x.cle === q.cle)), 'question répétée');
  }
});

test('partie courte ou longue : bon nombre, et mêmes proportions', async () => {
  const ctx = await contexte();
  for (const n of [5, 10, 20, 25]) {
    for (let k = 0; k < 20; k++) {
      const qs = Q.generateQuestions(ctx, n);
      assert.strictEqual(qs.length, n);
      assert(qs.some((q) => q.gen === 'quiEvaluation'));
      const generales = qs.filter((q) => ['culture', 'devine', 'notes', 'histoire'].includes(q.cat)).length;
      assert(generales >= Math.floor(n / 3) && generales < n / 2 + 1, `${generales} questions générales sur ${n}`);
    }
  }
});

test('thèmes bannis : jamais posés, et la partie garde sa longueur', async () => {
  assert.deepStrictEqual([...Q.IDS_THEMES, 'bans'].sort(), Object.keys(Q.CATEGORIES).sort()); // une nouvelle catégorie doit avoir sa place
  const ctx = await contexte({ bans: true });
  const GENERALES = ['culture', 'devine', 'notes', 'histoire'];
  const cas = [['evaluations'], ['kills', 'succes', 'amis'], GENERALES, Q.IDS_THEMES.filter((x) => !GENERALES.includes(x)), Q.IDS_THEMES.filter((x) => x !== 'heures' && x !== 'histoire')];
  for (const exclus of cas) {
    for (const n of [5, 15, 25]) {
      for (let k = 0; k < 8; k++) {
        const qs = Q.generateQuestions(ctx, n, [], exclus);
        assert.strictEqual(qs.length, n, exclus.join());
        assert(!qs.some((q) => exclus.includes(q.cat)), exclus.join());
        assert.strictEqual(new Set(qs.map((q) => q.cle)).size, n);
      }
    }
  }
});

test('tout le monde en privé, Store en panne : pas de crash', async () => {
  const vide = { ...(await steam.getPlayerData(J(4))) };
  const ctx = await Q.prepareGame([{ ...vide, pid: 'a', name: 'A' }, { ...vide, pid: 'b', name: 'B', steamid: J(5) }], { ...steam, getGameInfos: async () => new Map() });
  assert(Array.isArray(Q.generateQuestions(ctx, 15)));
});

test('joueur parti : retiré des choix, ou question annulée si elle parle de lui', () => {
  const q = { type: 'qcm', multi: true, joueurs: ['x'], options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'none' }], answers: ['a'], reveal: [{ pid: 'a' }, { pid: 'b' }, { pid: 'c' }] };
  assert.strictEqual(Q.sansPartis(q, ['x']), null);
  const r = Q.sansPartis(q, ['a']);
  assert.deepStrictEqual([r.answers, r.options.length, r.reveal.length], [['none'], 3, 2]);
  assert.strictEqual(Q.sansPartis({ ...q, multi: false }, ['a']), null);
});

test('images : jeu cité et jeux proposés, sans donner la réponse', async () => {
  const ctx = await contexte({ bans: true });
  const noms = new Map([...ctx.safe.values()].map((i) => [i.name, i.image]));
  let avec = 0;
  for (let k = 0; k < 15; k++) {
    for (const q of Q.generateQuestions(ctx)) {
      const p = enLangue(Q.toPublic(q), 'fr');
      if (p.image) { avec++; assert([...noms].some(([n, i]) => i === p.image && p.text.includes(n)), 'image non liée au texte : ' + p.text); }
      if (!p.capture) for (const o of p.options || []) assert.strictEqual(o.image ?? null, /^g\d/.test(o.id) ? noms.get(o.label) : null, o.label);
    }
  }
  assert(avec > 20);
  assert(!JSON.stringify([...noms.values()]).includes('999/'));
});

test('barème : base garantie, bonus de vitesse et écart entre le premier et le suivant', () => {
  assert.deepStrictEqual([0, 1000, 8000, 15000, 99000].map((x) => Q.bonusVitesse(x, 15000)), [250, 250, 138, 25, 25]);
  const q = { type: 'qcm', multi: false, options: [{ id: 'a' }, { id: 'b' }], answers: ['a'] };
  const pts = (q2, l) => { const m = Q.noter(q2, l.map(([id, rep, temps]) => ({ id, rep, temps })), 15000); return l.map(([id]) => m.get(id)?.points ?? 0); };
  assert.deepStrictEqual(pts(q, [['x', 'a', 900], ['y', 'a', 901]]), [1000, 900]); // une milliseconde suffit
  assert.deepStrictEqual(pts(q, [['x', 'b', 100], ['y', 'a', 900]]), [0, 1000]); // le faux rapide ne vole pas la place
  const huit = pts(q, Array.from({ length: 8 }, (_, i) => ['j' + i, 'a', 2000 + i]));
  assert(huit.every((p, i) => p > 500 && (!i || huit[i - 1] > p)), String(huit));
  const n = { type: 'number', answer: 100, tol: 50 };
  assert.deepStrictEqual(pts(n, [['x', 75, 500], ['y', 100, 900]]), [500, 1000]); // plus précis, donc pas derrière
});

test('questions générales : au moins 5 par partie, faits complets, image à deviner sans fuite', async () => {
  const T = require('../trivia');
  for (const [t, bon, faux] of T.CHOIX) assert(new Set([bon, ...faux]).size === 4, t);
  for (const [t, a] of T.ANNEES) assert(a >= 1990 && a <= 2026, t);
  const ctx = await contexte();
  for (let k = 0; k < 40; k++) assert(Q.generateQuestions(ctx).filter((q) => ['culture', 'devine', 'notes', 'histoire'].includes(q.cat)).length >= 5);
  // Un pseudo ne masque que des mots entiers
  const dan = { ...ctx, players: ctx.players.map((p) => ({ ...p, name: p.name === 'Bob' ? 'Tric' : p.name })) };
  for (let k = 0; k < 60; k++) assert(!/████heurs/.test(Q.CATEGORIES.evaluations.quiEvaluation(dan).citation.texte));
  const q = Q.CATEGORIES.devine.capture(ctx);
  assert.match(q.capture, /^https:\/\/shared\.steamstatic\.com\/.*600x338\.jpg\?t=1$/);
  assert.strictEqual(Q.toPublic({ ...q, num: 1 }).capture, true);
  for (let k = 0; k < 50; k++) {
    const d = Q.CATEGORIES.devine.description(ctx);
    for (const l of LANGUES) for (const m of LANGUES) assert(!d.citation.texte[l].includes(d.options.find((o) => o.id === d.answers[0]).label[m]), d.citation.texte[l]);
  }
});

test('points', () => {
  const o = (...ids) => ids.map((id) => ({ id }));
  const note = (q, rep) => Q.scoreAnswer(q, Q.lireReponse(q, rep));
  const un = { type: 'qcm', multi: false, options: o('a', 'b'), answers: ['a'] };
  assert.deepStrictEqual([note(un, 'a'), note(un, 'b'), note(un, ['a']), note(un, 'z')], [1000, 0, 0, 0]);
  const multi = { type: 'qcm', multi: true, options: o('a', 'b', 'c', 'none'), answers: ['a', 'b'] };
  assert.deepStrictEqual([note(multi, ['a', 'b']), note(multi, ['a']), note(multi, ['a', 'b', 'c']), note(multi, ['a', 'none']), note(multi, ['z']), note(multi, [])], [1000, 500, 0, 0, 0, 0]);
  const n = { type: 'number', answer: 100, tol: 50 };
  assert.deepStrictEqual([note(n, '100'), note(n, ' 75 '), note(n, '75,0'), note(n, '500')], [1000, 500, 500, 0]);
  for (const x of ['', '0x10', '1e3', 'abc', [100], null, 100, '-5', '9'.repeat(50)]) assert.strictEqual(Q.lireReponse(n, x), null);
});

test('difficulté : pas de réponse donnée par la série, et des leurres qui ressemblent au bon jeu', async () => {
  for (const [a, b, r] of [['Portal', 'Portal 2', true], ['DARK SOULS III', 'DARK SOULS™: REMASTERED', true], ['Assassin\'s Creed Odyssey', 'Assassin\'s Creed Valhalla', true],
    ['The Witcher 3: Wild Hunt', 'The Witcher 2', true], ['Half-Life 2: Episode One', 'Half-Life', true], ['Rust', 'Rusty Lake', false], ['World of Tanks', 'World of Warships', false], ['Dota 2', 'Portal 2', false]]) {
    assert.strictEqual(Q.memeLicence(a, b), r, a + ' / ' + b);
  }
  const ctx = await contexte();
  const c = Q.CATEGORIES;
  const uneLicence = (q, l = q.options) => l.forEach((x, i) => l.slice(i + 1).forEach((y) => assert(!Q.memeLicence(x.label.fr, y.label.fr), q.text + JSON.stringify(l))));
  let intrus = 0;
  for (let k = 0; k < 150; k++) {
    const q = c.devine.intrusStudio(ctx);
    if (q) { intrus++; uneLicence(q); }
    for (const fn of [c.culture.sortiPremier, c.culture.sortiDernier, c.notes.mieuxNote, c.notes.plusCher]) { const x = fn(ctx); if (x) uneLicence(x); }
    for (const fn of [c.devine.intrusStudio, c.devine.jeuDuStudio]) assert(!/Valve/.test(fn(ctx)?.text.fr), 'Valve : trop facile');
  }
  assert(intrus > 0);
});

test('anglais : chaque question est entièrement traduite', async () => {
  const ctx = await contexte({ bans: true });
  // Pseudos et évaluations restent tels que les joueurs les ont écrits
  const francais = /[«»àâçéèêëîïôùûœ]|\?\?| \?|\{|\b(le|la|les|un|une|des|du|est|sont|qui|quel|quelle|jeu|jeux|joueurs?|heures?|jours?|amis?|avec|aucun|personne|oui|non|jamais|succès|jouable)\b/i;
  const verifier = (q, ou) => {
    const en = enLangue({ ...Q.toPublic(q), ...Q.toReveal(q) }, 'en');
    const fr = enLangue({ ...Q.toPublic(q), ...Q.toReveal(q) }, 'fr');
    assert(typeof en.text === 'string' && en.text !== fr.text, 'non traduite : ' + ou);
    assert(!/\{\w+\}/.test(JSON.stringify([fr.text, fr.options, fr.stats])), ou);
    const textes = [en.text, en.unit, en.citation?.source, typeof q.citation?.texte === 'string' ? '' : en.citation?.texte, ...(en.options || []).map((o) => o.label), ...en.stats.flatMap((x) => [x.label, x.value])];
    for (const x of textes) assert(!francais.test(String(x ?? '').replace(/Chloé|Minh Le/g, '')), `${ou} : ${x}`);
    assert.deepStrictEqual(en.options?.map((o) => o.id), fr.options?.map((o) => o.id), ou);
  };
  for (const [cat, gens] of Object.entries(Q.CATEGORIES)) {
    for (const [gen, fn] of Object.entries(gens)) for (let k = 0; k < 60; k++) { const q = fn(ctx); if (q) verifier(q, `${cat}.${gen}`); }
  }
  const { ANNEES, CHOIX, CHIFFRES } = require('../trivia');
  for (const [q] of [...ANNEES, ...CHOIX, ...CHIFFRES]) assert(q.en && q.fr !== q.en && !/ \?|[«»é]/.test(q.en), q.en);
});

test('langues : quantités, valeurs insérées et choix de la langue', () => {
  assert.deepStrictEqual([0, 1, 2, 1500].map((v) => quantite(v, 'jeu')), [{ fr: '0 jeu', en: '0 games' }, { fr: '1 jeu', en: '1 game' }, { fr: '2 jeux', en: '2 games' }, { fr: '1 500 jeux', en: '1,500 games' }]);
  assert.deepStrictEqual([quantite(9.75, '€'), quantite(12, '%')], [{ fr: '9,75 €', en: '€9.75' }, { fr: '12 %', en: '12%' }]);
  assert.strictEqual(texte('{a} et {b}', '{a} and {b}', { a: '{b}', b: '$&' }).en, '{b} and $&'); // un pseudo n'est jamais interprété
  assert.deepStrictEqual(enLangue({ x: [texte('oui', 'yes'), 3, null], y: 'tel quel' }, 'en'), { x: ['yes', 3, null], y: 'tel quel' });
});
