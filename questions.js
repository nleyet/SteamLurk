'use strict';
// questions.js : génère les questions d'une partie à partir des données Steam.
// 2 types : 'qcm' (multi: false = 1 bonne réponse, multi: true = plusieurs) et 'number' (champ libre).
// Chaque texte affiché existe en français et en anglais ({ fr, en }, voir langues.js).
// Les réponses restent sur le serveur : pendant la question, on n'envoie que toPublic(q).
// Chaque question liste les joueurs indispensables (q.joueurs) : si l'un part, elle est retirée.

const crypto = require('crypto');
const { ANNEES, CHOIX, CHIFFRES } = require('./trivia');
const { t, dans, deux, pareil, quantite, nomUnite, moisAnnee, jourMoisAnnee } = require('./langues');

const NB_QUESTIONS = 15;
const MAX_JOUEURS = 8;
const MAX_JEUX = 1500;        // jeux dont on demande les infos au Store
const MAX_JEUX_SUCCES = 3;
// Répartition d'une partie de 15 questions ; pour une autre longueur, les mêmes proportions (part)
const MAX_PAR_CATEGORIE = 3;
const MIN_EVALUATIONS = 2;    // la question vedette : au moins 2 par partie si possible
const GENERALES = ['culture', 'devine', 'notes', 'histoire']; // pas besoin de connaître les joueurs
const AVIS_JEU_CONNU = 30000; // évaluations à partir desquelles un jeu du top 100 est proposé à tout le monde
const MIN_GENERALES = 5;
const MAX_GENERALES = 7;
const INTRUS_MINI = 0.6;      // ressemblance moyenne minimale entre l'intrus et les 3 autres jeux
const NONE = 'none';
const TOL_ANNEE = 3;
const TOL_POURCENT = 15;

// ---------- Outils ----------
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const pick = (arr) => (arr.length ? arr[crypto.randomInt(arr.length)] : null);
const round = Math.round;
const somme = (arr, fn) => arr.reduce((t, x) => t + (fn(x) || 0), 0);
const annee = (ts) => new Date(ts * 1000).getUTCFullYear();
const enH = (minutes) => round(minutes / 60);
const enHeures = (v) => quantite(v, 'h');
const enPct = (v) => quantite(v, '%');
const BONNE = t('bonne réponse', 'correct answer');
const AUCUN = t('Aucun', 'None of them');
const tolQte = (v) => Math.max(3, Math.abs(v) * 0.5);

const INVISIBLES = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const nettoyer = (x, max) => String(x ?? '').replace(INVISIBLES, '').normalize('NFC').trim().slice(0, max);
const echapper = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Préparation de la partie ----------
// joueurs : [{ pid, name, bans, ...getPlayerData }] ; src : fonctions de steam.js ; options.bans : accord de TOUS
async function prepareGame(joueurs, src, options = {}) {
  if (!Array.isArray(joueurs) || joueurs.length < 2) throw new Error('pas assez de joueurs');
  const players = joueurs.slice(0, MAX_JOUEURS).map((p) => {
    const games = new Map((p.games || []).map((g) => [g.appid, g]));
    return {
      ...p,
      id: p.pid,
      priv: games.size === 0,
      games,
      minutes: somme([...games.values()], (g) => g.minutes),
      friends: p.friends ? new Map(p.friends.map((f) => [f.steamid, f.depuis])) : null,
    };
  });
  const pub = players.filter((p) => !p.priv);

  // Infos du Store, en commençant par les jeux les plus partagés et les plus joués
  const poids = new Map();
  const ajouter = (id, v) => poids.set(id, (poids.get(id) || 0) + v);
  for (const p of players) {
    for (const g of p.games.values()) ajouter(g.appid, 1e6 + g.minutes);
    for (const l of [p.recents, p.wishlist, p.reviews]) for (const x of l || []) ajouter(x.appid, 1e6);
    if (p.enCours) ajouter(p.enCours, 1e9);
    if (p.badgeFavori) ajouter(p.badgeFavori, 1e9);
  }
  const appids = [...poids].sort((a, b) => b[1] - a[1]).slice(0, MAX_JEUX).map(([id]) => id);
  const top = (await Promise.resolve().then(() => src.getPopulaires?.()).catch(() => null)) || [];
  for (const id of top) if (!poids.has(id)) appids.push(id);
  const infos = await src.getGameInfos(appids);
  const safe = new Map(); // jeux qu'on a le droit de citer
  for (const id of appids) {
    const i = infos.get(id);
    const name = nettoyer(i?.name, 100);
    if (i && i.adult === false && name) safe.set(id, { ...i, name, nameEn: nettoyer(i.nameEn, 100) || name });
  }

  // Les tags sont comparés par leur nom français ; l'anglais ne sert qu'à l'affichage
  const tagsEn = new Map();
  for (const i of safe.values()) i.tags.forEach((x, k) => { if (i.tagsEn?.[k]) tagsEn.set(x, i.tagsEn[k]); });

  // Temps et nombre de jeux par tag
  for (const p of players) {
    p.tags = new Map();
    for (const g of p.games.values()) {
      for (const t of safe.get(g.appid)?.tags || []) {
        const e = p.tags.get(t) || { minutes: 0, jeux: 0 };
        e.minutes += g.minutes;
        e.jeux++;
        p.tags.set(t, e);
      }
    }
  }

  // Prix d'une bibliothèque : seulement si le Store a répondu pour presque tous ses jeux
  for (const p of players) p.prixFiables = !p.priv && [...p.games.keys()].filter((id) => infos.has(id)).length >= 0.9 * p.games.size;

  const ctx = { players, pub, safe, tagsEn, bans: null, succes: [], kills: [], enLigne: new Map(), metacritic: new Map(), maintenant: Date.now() / 1000 };

  // Données supplémentaires : chacune peut échouer sans bloquer la partie
  const joues = [...safe.keys()].map((id) => ({ id, joueurs: pub.filter((p) => (p.games.get(id)?.minutes || 0) >= 60) }));
  const partages = joues.filter((j) => j.joueurs.length >= 2)
    .sort((a, b) => b.joueurs.length - a.joueurs.length
      || somme(b.joueurs, (p) => p.games.get(b.id).minutes) - somme(a.joueurs, (p) => p.games.get(a.id).minutes));
  const connus = joues.filter((j) => j.joueurs.length).sort((a, b) => b.joueurs.length - a.joueurs.length).slice(0, 40);
  ctx.connus = connus.map((j) => j.id);
  ctx.top = new Map(top.map((id, i) => [id, i + 1]));
  // Questions générales : les jeux du groupe et les plus joués de Steam
  ctx.generaux = [...new Set([...ctx.connus, ...top.filter((id) => safe.get(id)?.note?.nb >= AVIS_JEU_CONNU).slice(0, 60)])].filter((id) => safe.has(id));
  ctx.fiches = new Map();
  const sansEchec = (fn) => Promise.resolve().then(fn).catch(() => null);

  await Promise.all([
    sansEchec(async () => { ctx.fiches = await src.getFiches(shuffle(ctx.generaux).slice(0, 24)); }),
    options.bans === true && sansEchec(async () => { ctx.bans = await src.getBans(players.map((p) => p.steamid)); }),
    ...partages.slice(0, MAX_JEUX_SUCCES).map(({ id }) => sansEchec(async () => {
      const r = await src.getSucces(id, pub.filter((p) => p.games.has(id)).map((p) => p.steamid));
      if (r && r.joueurs.size >= 1) ctx.succes.push(r);
    })),
    ...src.JEUX_KILLS.filter((id) => safe.has(id) && pub.filter((p) => p.games.has(id)).length >= 2).map((id) => sansEchec(async () => {
      const lignes = await Promise.all(pub.filter((p) => p.games.has(id)).map(async (p) => ({ p, v: await src.getKills(id, p.steamid) })));
      const ok = lignes.filter((l) => l.v !== null);
      if (ok.length >= 2) ctx.kills.push({ appid: id, lignes: ok, tous: ok.length === lignes.length });
    })),
    ...shuffle(ctx.connus).slice(0, 8).map((id) => sansEchec(async () => {
      const v = await src.getJoueursEnLigne(id);
      if (v) ctx.enLigne.set(id, v);
    })),
    ...shuffle(ctx.connus).slice(0, 4).map((id) => sansEchec(async () => {
      const v = await src.getMetacritic(id);
      if (v) ctx.metacritic.set(id, v);
    })),
  ]);
  return ctx;
}

// ---------- Fabriques de questions ----------
const ids = (list) => list.map((p) => p.id);
const optsJoueurs = (list) => list.map((p) => ({ id: p.id, pid: p.id, label: p.name }));
const nom = (ctx, id) => { ctx.cites?.add(id); const { name, nameEn } = ctx.safe.get(id); return { fr: name, en: nameEn }; };
const etiquette = (ctx, tag) => ({ fr: tag, en: ctx.tagsEn.get(tag) || tag });
const etiquettes = (ctx, tags) => deux((l) => tags.map((x) => etiquette(ctx, x)[l]).join(', '));

// Images : celle de chaque jeu proposé, et celle du jeu cité dans le texte s'il n'y en a qu'un.
// Ne se fie qu'au texte déjà public : une image ne peut pas donner la réponse.
function illustrer(ctx, q) {
  if (q.capture) return q; // une image à deviner : pas d'autre image
  let reste = q.text.fr;
  const cites = [];
  for (const id of [...ctx.cites].sort((a, b) => ctx.safe.get(b).name.length - ctx.safe.get(a).name.length)) {
    const { name } = ctx.safe.get(id);
    if (reste.includes(name)) { cites.push(id); reste = reste.replaceAll(name, ' '); }
  }
  const image = cites.length === 1 ? ctx.safe.get(cites[0]).image : null;
  const options = q.options?.map((o) => {
    const img = /^g\d+$/.test(o.id) && ctx.safe.get(Number(o.id.slice(1)))?.image;
    return img ? { ...o, image: img } : o;
  });
  return { ...q, ...(image ? { image } : {}), ...(options ? { options } : {}) };
}
const jeux = (p) => [...p.games.values()];
const minutesSur = (p, id) => p.games.get(id)?.minutes || 0;

// "Qui a le plus de…" : ignorée si égalité en tête ou données manquantes
function quiLePlus(text, list, fn, fmt, asc = false) {
  const r = list.map((p) => ({ p, v: fn(p) })).filter((e) => Number.isFinite(e.v));
  if (r.length < 2) return null;
  r.sort((a, b) => (asc ? a.v - b.v : b.v - a.v));
  if (r[0].v === r[1].v || pareil(fmt(r[0].v), fmt(r[1].v))) return null;
  const dans = new Set(r.map((e) => e.p));
  return {
    type: 'qcm', multi: false, text,
    joueurs: [r[0].p.id],
    options: optsJoueurs(list.filter((p) => dans.has(p))),
    answers: [r[0].p.id],
    reveal: r.map((e) => ({ pid: e.p.id, label: e.p.name, value: fmt(e.v) })),
  };
}

// "Qui a… ?" (plusieurs réponses). detail(p) : ce qu'on montre à la révélation
function quiParmi(text, list, test, detail = (p) => (test(p) ? t('oui', 'yes') : t('non', 'no'))) {
  if (list.length < 2) return null;
  const bons = list.filter(test);
  return {
    type: 'qcm', multi: true, text, joueurs: [],
    options: [...optsJoueurs(list), { id: NONE, label: t('Personne', 'Nobody') }],
    answers: bons.length ? ids(bons) : [NONE],
    reveal: list.map((p) => ({ pid: p.id, label: p.name, value: detail(p) })),
  };
}

// 1 bon jeu + 3 leurres. valeur(id) : stat affichée pour chaque choix à la révélation
function quelJeu(ctx, text, bonId, leurres, { valeur, joueurs = [], ...reste } = {}) {
  if (!ctx.safe.has(bonId)) return null;
  const noms = [nom(ctx, bonId)];
  const faux = [];
  for (const id of leurres) {
    if (faux.length === 3) break;
    if (id === bonId || !ctx.safe.has(id) || noms.some((n) => pareil(n, nom(ctx, id)))) continue;
    noms.push(nom(ctx, id));
    faux.push(id);
  }
  if (faux.length < 3) return null;
  const choix = [bonId, ...faux];
  return {
    type: 'qcm', multi: false, text, joueurs, ...reste,
    options: shuffle(choix).map((id) => ({ id: 'g' + id, label: nom(ctx, id) })),
    answers: ['g' + bonId],
    reveal: valeur ? choix.map((id) => ({ label: nom(ctx, id), value: valeur(id) })) : [{ label: nom(ctx, bonId), value: BONNE }],
  };
}

// "Lequel de ces jeux a le plus de…" : gagnant strict, face à 3 jeux juste derrière lui (jamais deux de la même série)
function jeuMax(ctx, text, candidats, score, valeur, asc = false) {
  const tri = shuffle(candidats).sort((a, b) => (asc ? score(a) - score(b) : score(b) - score(a)));
  for (let essai = 0; essai < 8 && tri.length >= 4; essai++) {
    const i = crypto.randomInt(tri.length - 3);
    const gagnant = tri[i];
    const derriere = tri.slice(i + 1).filter((id) => score(id) !== score(gagnant) && !pareil(valeur(id), valeur(gagnant)));
    const q = quelJeu(ctx, text, gagnant, shuffle(uneParSerie(ctx, derriere, [gagnant], 6)), { valeur });
    if (q) return q;
  }
  return null;
}

// Mots (studio, tag) : 1 bon + 3 leurres
function quelMot(text, bon, leurres, joueurs, reveal) {
  if (!bon) return null;
  const faux = [];
  for (const x of leurres) if (faux.length < 3 && ![bon, ...faux].some((y) => pareil(x, y))) faux.push(x);
  if (faux.length < 3) return null;
  const choix = [bon, ...faux].map((label, i) => ({ id: 'm' + i, label }));
  return {
    type: 'qcm', multi: false, text, joueurs,
    options: shuffle(choix), answers: ['m0'],
    reveal: reveal || [{ label: bon, value: BONNE }],
  };
}

// Duos : il faut au moins 3 duos comparables
function quelDuo(ctx, text, fn, fmt, asc = false) {
  const duos = [];
  ctx.players.forEach((a, i) => ctx.players.slice(i + 1).forEach((b) => {
    const v = fn(a, b);
    if (Number.isFinite(v)) duos.push({ id: `${a.id}+${b.id}`, a, b, v });
  }));
  duos.sort((x, y) => (asc ? x.v - y.v : y.v - x.v));
  if (duos.length < 3 || duos[0].v === duos[1].v || pareil(fmt(duos[0].v), fmt(duos[1].v))) return null;
  const choix = [duos[0], ...shuffle(duos.slice(1)).slice(0, 3)];
  const label = (d) => `${d.a.name} & ${d.b.name}`;
  return {
    type: 'qcm', multi: false, text,
    joueurs: [...new Set(choix.flatMap((d) => [d.a.id, d.b.id]))],
    options: shuffle(choix).map((d) => ({ id: d.id, label: label(d) })),
    answers: [duos[0].id],
    reveal: choix.sort((x, y) => (asc ? x.v - y.v : y.v - x.v)).map((d) => ({ label: label(d), value: fmt(d.v) })),
  };
}

function nombre(text, answer, { tol, unit = null, txt, joueurs = [] }) {
  if (!Number.isFinite(answer)) return null;
  return {
    type: 'number', text, answer, tol: tol ?? tolQte(answer), unit: nomUnite(unit), joueurs: ids(joueurs),
    reveal: [{ label: t('Réponse', 'Answer'), value: txt || (unit ? quantite(answer, unit) : String(answer)) }],
  };
}
const enAnnee = (text, ts, joueurs = []) => nombre(text, annee(ts), { tol: TOL_ANNEE, txt: moisAnnee(ts), joueurs });

const deuxJoueurs = (list) => { const d = shuffle(list).slice(0, 2); return d.length === 2 ? d : null; };
const amisDepuis = (a, b) => a.friends?.get(b.steamid) || b.friends?.get(a.steamid) || null;
const sontAmis = (a, b) => !!(a.friends?.has(b.steamid) || b.friends?.has(a.steamid));
const communs = (a, b) => (a.priv || b.priv ? NaN : [...a.games.keys()].filter((id) => b.games.has(id)).length);
const amisCommuns = (a, b) => (a.friends && b.friends ? [...a.friends.keys()].filter((id) => b.friends.has(id)).length : NaN);
const heures2w = (p) => enH(somme(p.recents || jeux(p), (g) => g.minutes2w));
const minutesCoop = (ctx, p) => somme(jeux(p).filter((g) => ctx.safe.get(g.appid)?.coop), (g) => g.minutes);
const minutesTag = (p, t) => p.tags.get(t)?.minutes || 0;

// Tags joués par au moins 2 joueurs
function tagPartage(ctx) {
  const n = new Map();
  for (const p of ctx.pub) for (const [t, e] of p.tags) if (e.minutes >= 60) n.set(t, (n.get(t) || 0) + 1);
  return pick([...n].filter(([, x]) => x >= 2).map(([t]) => t));
}
function studiosDe(ctx, p) {
  const m = new Map();
  for (const g of jeux(p)) for (const st of ctx.safe.get(g.appid)?.studios || []) m.set(st, (m.get(st) || 0) + g.minutes);
  return m;
}
const unJeuDe = (ctx, p, test = () => true) => pick(jeux(p).filter((g) => ctx.safe.has(g.appid) && test(g)));
const autresJeuxDe = (ctx, p, n = 6) => shuffle(jeux(p).filter((g) => ctx.safe.has(g.appid)).sort((a, b) => b.minutes - a.minutes).slice(0, n).map((g) => g.appid));
const leurresGroupe = (ctx, exclure = () => false) => [
  ...shuffle(ctx.connus.filter((id) => !exclure(id))),
  ...shuffle([...ctx.safe.keys()].filter((id) => !exclure(id))),
];
// Jeux possédés mais pas ses plus joués : ceux-là, tout le monde sait qu'il les a
const peuJoues = (ctx, p) => jeux(p).filter((g) => ctx.safe.has(g.appid)).sort((a, b) => b.minutes - a.minutes).slice(p.games.size > 20 ? 5 : 0).map((g) => g.appid);
// Pour « Qui a… ? » : ce qui départage le groupe, sinon ce qu'au moins une personne a
function partage(liste, combien, total) {
  const oui = liste.filter((x) => combien(x) > 0);
  const mixte = oui.filter((x) => combien(x) < total);
  return mixte.length ? mixte : oui;
}
const dureeTag = (ctx, p) => somme(jeux(p).filter((g) => ctx.safe.has(g.appid)), (g) => g.minutes);

// Une évaluation à deviner : pseudos des joueurs masqués, texte raccourci
function citation(ctx, texte, aussiMasquer = [], max = 280) {
  let t = nettoyer(texte.replace(/\s+/g, ' '), 2000);
  const mots = [...ctx.players.map((p) => p.name.replace(/ \(\d+\)$/, '')), ...aussiMasquer].filter((x) => x.length >= 3).sort((a, b) => b.length - a.length);
  for (const m of mots) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${echapper(m)}s?(?![\\p{L}\\p{N}])`, 'giu'), '████'); // mots entiers : « Dan » ne masque pas « dans »
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}
const evaluations = (ctx, min) => ctx.players.flatMap((p) => p.reviews
  .filter((r) => ctx.safe.has(r.appid) && r.texte.replace(/[^\p{L}\p{N}]/gu, '').length >= min)
  .map((r) => ({ p, r })));

const motsDuTitre = (n) => [n, licence(n), ...n.split(/\s*[:\-–—]\s*/), ...n.split(/[^\p{L}\p{N}]+/u).filter((m) => m.length >= 4)];
// Mauvaises réponses pour deviner un jeu : jamais une autre version du même (« GTA V Version originale / améliorée »)
const serie = (n) => n.toLowerCase().replace(/[™®©]/g, '').replace(/\s*[-–—:(]?\s*(version|édition|edition|remastered|definitive|special|enhanced|legacy)\b.*$/, '').trim();
// Même licence : « Portal » et « Portal 2 », « Assassin's Creed Odyssey » et « Assassin's Creed Valhalla »
const licence = (n) => serie(n).replace(/^(the|a) /, '').replace(/:.*$/, '').replace(/\s+([ivx]+|\d+)$/, '').trim();
function memeLicence(a, b) {
  const [x, y] = [licence(a), licence(b)];
  const debut = (n) => n.split(' ').slice(0, 2).join(' ');
  return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ') || (x.includes(' ') && debut(x) === debut(y) && debut(x).length > 8);
}
// Les n premiers jeux de la liste, un seul par licence (et aucun de celles de "deja")
function uneParSerie(ctx, liste, deja = [], n = Infinity) {
  const pris = [];
  for (const id of liste) {
    if (pris.length >= n) break;
    if (![...deja, ...pris].some((x) => memeLicence(ctx.safe.get(x).name, ctx.safe.get(id).name))) pris.push(id);
  }
  return pris;
}

// Ressemblance entre deux jeux : étiquettes en commun (les rares comptent plus), époque et popularité
function frequence(ctx, tag) { // part des jeux qui ont cette étiquette
  if (!ctx.frequence) {
    ctx.frequence = new Map();
    for (const i of ctx.safe.values()) for (const t of i.tags) ctx.frequence.set(t, (ctx.frequence.get(t) || 0) + 1);
  }
  return ctx.frequence.get(tag) / ctx.safe.size;
}
function ressemblance(ctx, a, b) {
  const [x, y] = [ctx.safe.get(a), ctx.safe.get(b)];
  const poids = (t) => Math.log(1 + 1 / frequence(ctx, t));
  let v = somme(x.tags.filter((t) => y.tags.includes(t)), poids) / (somme(x.tags, poids) || 1);
  if (x.sortie && y.sortie) v += 0.25 * Math.max(0, 1 - Math.abs(annee(x.sortie) - annee(y.sortie)) / 10);
  if (x.note && y.note) v += 0.25 * Math.max(0, 1 - Math.abs(Math.log10(x.note.nb / y.note.nb)) / 2);
  return v;
}
// Mauvaises réponses crédibles : les jeux de la liste qui ressemblent le plus au bon, dans un ordre un peu mélangé
function proches(ctx, id, liste) {
  const n = serie(ctx.safe.get(id).name);
  const tri = [...new Set(liste)].filter((x) => x !== id && ctx.safe.has(x) && serie(ctx.safe.get(x).name) !== n)
    .map((x) => [x, ressemblance(ctx, id, x)]).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([x]) => x);
  const l = uneParSerie(ctx, tri);
  return [...shuffle(l.slice(0, 5)), ...l.slice(5)];
}

// Studios : ceux de Valve sont connus de tous, et « Ubisoft Paris » face à « Ubisoft Montreal » serait injuste
const premierMot = (st) => st.toLowerCase().replace(/^the /, '').split(/[\s,]/)[0];
const memeStudio = (a, b) => premierMot(a) === premierMot(b);
const titreDitStudio = ({ name, studios }) => motsDuTitre(name).some((m) => studios[0].toLowerCase().includes(m.toLowerCase())) || name.toLowerCase().includes(premierMot(studios[0]));
const studioADeviner = (i) => i.studios.length === 1 && premierMot(i.studios[0]) !== 'valve' && !titreDitStudio(i);
const dateADeviner = (i) => i.sortie && !/\b(19|20)\d\d\b|\b\d\d$/.test(i.name); // « F1 2021 » ou « FC 25 » donnent la réponse
const notes = (ctx) => ctx.generaux.filter((id) => ctx.safe.get(id).note);
const pctPositif = (ctx, id) => t('{n} positives', '{n} positive', { n: enPct(ctx.safe.get(id).note.pct) });
const euros = (v) => quantite(v, '€');
const valeur = (ctx, p, test = () => true) => (!p.prixFiables ? NaN : round(somme(jeux(p).filter(test), (g) => ctx.safe.get(g.appid)?.prix)));

// ---------- Générateurs, par catégorie ----------
const CATEGORIES = {
  evaluations: {
    quiEvaluation(ctx) {
      const e = pick(evaluations(ctx, 4));
      if (!e) return null;
      const cle = e.r.texte.toLowerCase();
      if (ctx.players.some((x) => x !== e.p && x.reviews.some((r) => r.appid === e.r.appid && r.texte.toLowerCase() === cle))) return null;
      return {
        type: 'qcm', multi: false, joueurs: [e.p.id],
        text: t('Qui a écrit cette évaluation sur {jeu} ?', 'Who wrote this review of {jeu}?', { jeu: nom(ctx, e.r.appid) }),
        citation: { texte: citation(ctx, e.r.texte), pour: e.r.pour },
        options: optsJoueurs(ctx.players), answers: [e.p.id],
        reveal: [{ pid: e.p.id, label: e.p.name, value: e.r.pour ? t('recommande', 'recommends it') : t('ne recommande pas', 'does not recommend it') }],
      };
    },
    jeuEvaluation(ctx) {
      const e = pick(evaluations(ctx, 25));
      if (!e) return null;
      const n = nom(ctx, e.r.appid);
      return quelJeu(ctx, t('De quel jeu parle cette évaluation de {nom} ?', 'Which game is this review by {nom} about?', { nom: e.p.name }), e.r.appid,
        [...proches(ctx, e.r.appid, [...e.p.games.keys(), ...ctx.connus]), ...leurresGroupe(ctx)], { joueurs: [e.p.id], citation: { texte: citation(ctx, e.r.texte, motsDuTitre(n.fr).concat(motsDuTitre(n.en))), pour: e.r.pour } });
    },
    plusEvaluations: (ctx) => quiLePlus(t('Qui a publié le plus d\'évaluations sur Steam ?', 'Who has posted the most reviews on Steam?'),
      ctx.players.filter((p) => p.reviews.length && p.reviews.length < 20), (p) => p.reviews.length, (v) => quantite(v, 'evaluation')),
  },

  heures: {
    noLife(ctx) {
      const id = pick(ctx.connus.filter((x) => ctx.pub.filter((p) => minutesSur(p, x) >= 60).length >= 2));
      return id && quiLePlus(t('Qui a le plus d\'heures sur {jeu} ?', 'Who has the most hours in {jeu}?', { jeu: nom(ctx, id) }), ctx.pub, (p) => enH(minutesSur(p, id)), enHeures);
    },
    jeuLePlusJoue(ctx) {
      const p = pick(ctx.pub);
      const tri = p ? jeux(p).sort((a, b) => b.minutes - a.minutes) : [];
      if (tri.length < 2 || tri[0].minutes === tri[1].minutes) return null;
      return quelJeu(ctx, t('Quel est le jeu le plus joué de {nom} ?', 'What is {nom}\'s most played game?', { nom: p.name }), tri[0].appid, autresJeuxDe(ctx, p),
        { joueurs: [p.id], valeur: (id) => enHeures(enH(minutesSur(p, id))) });
    },
    marathonien: (ctx) => quiLePlus(t('Qui a le plus d\'heures de jeu au total ?', 'Who has the most total playtime?'), ctx.pub, (p) => enH(p.minutes), enHeures),
    fidele: (ctx) => quiLePlus(t('Qui consacre la plus grande part de son temps à un seul jeu ?', 'Who has spent the largest share of their playtime on a single game?'),
      ctx.pub.filter((p) => p.minutes >= 600), (p) => round(100 * Math.max(...jeux(p).map((g) => g.minutes)) / p.minutes), enPct),
    jeuDuGroupe(ctx) {
      const m = (id) => somme(ctx.pub, (p) => minutesSur(p, id));
      const tri = [...new Set(ctx.pub.flatMap((p) => [...p.games.keys()]))].sort((a, b) => m(b) - m(a));
      if (tri.length < 2 || m(tri[0]) === m(tri[1])) return null;
      return quelJeu(ctx, t('Sur quel jeu le groupe a-t-il cumulé le plus d\'heures ?', 'Which game has the group spent the most hours on?'), tri[0], shuffle(tri.slice(1, 6)), { valeur: (id) => enHeures(enH(m(id))) });
    },
    heuresSurJeu(ctx) {
      const p = pick(ctx.pub);
      const g = p && unJeuDe(ctx, p, (x) => x.minutes >= 300);
      return g && nombre(t('Combien d\'heures {nom} a sur {jeu} ?', 'How many hours does {nom} have in {jeu}?', { nom: p.name, jeu: nom(ctx, g.appid) }), enH(g.minutes), { unit: 'h', joueurs: [p] });
    },
    heuresTotal(ctx) {
      const p = pick(ctx.pub);
      return p && nombre(t('Combien d\'heures {nom} a au total sur Steam ?', 'How many hours does {nom} have on Steam in total?', { nom: p.name }), enH(p.minutes), { unit: 'h', joueurs: [p] });
    },
    pourcentJeu(ctx) {
      const p = pick(ctx.pub.filter((x) => x.minutes >= 600));
      const g = p && unJeuDe(ctx, p, (x) => x.minutes / p.minutes >= 0.05);
      return g && nombre(t('Quel % de son temps total {nom} a passé sur {jeu} ?', 'What % of their total playtime has {nom} spent on {jeu}?', { nom: p.name, jeu: nom(ctx, g.appid) }), round(100 * g.minutes / p.minutes), { tol: TOL_POURCENT, unit: '%', joueurs: [p] });
    },
    heuresGroupeJeu(ctx) {
      const id = pick(ctx.connus.filter((x) => ctx.pub.filter((p) => minutesSur(p, x) >= 60).length >= 2));
      return id && nombre(t('Combien d\'heures le groupe a cumulées sur {jeu} ?', 'How many hours has the group spent on {jeu} in total?', { jeu: nom(ctx, id) }), enH(somme(ctx.pub, (p) => minutesSur(p, id))), { unit: 'h', joueurs: ctx.pub });
    },
  },

  plateformes: {
    nomade: (ctx) => quiLePlus(t('Qui a le plus d\'heures sur Steam Deck ?', 'Who has the most hours on Steam Deck?'), ctx.pub, (p) => enH(somme(jeux(p), (g) => g.deck)), enHeures),
    jeuDeck(ctx) {
      const p = pick(ctx.pub.filter((x) => jeux(x).some((g) => g.deck >= 60)));
      if (!p) return null;
      const tri = jeux(p).sort((a, b) => b.deck - a.deck);
      if (tri.length < 2 || tri[0].deck === tri[1].deck) return null;
      return quelJeu(ctx, t('Sur quel jeu {nom} a le plus d\'heures sur Steam Deck ?', 'Which game has {nom} played the most on Steam Deck?', { nom: p.name }), tri[0].appid, [...shuffle(tri.slice(1, 6).filter((g) => g.deck).map((g) => g.appid)), ...autresJeuxDe(ctx, p)],
        { joueurs: [p.id], valeur: (id) => enHeures(enH(p.games.get(id).deck)) });
    },
    quiLinux(ctx) {
      const m = (p) => somme(jeux(p), (g) => Math.max(g.linux, g.deck));
      return ctx.pub.some(m) ? quiParmi(t('Qui a déjà joué sur Linux (Steam Deck compris) ?', 'Who has ever played on Linux (Steam Deck included)?'), ctx.pub, (p) => m(p) > 0) : null;
    },
    quiMac(ctx) {
      const m = (p) => somme(jeux(p), (g) => g.mac);
      return ctx.pub.some(m) ? quiParmi(t('Qui a déjà joué sur Mac ?', 'Who has ever played on Mac?'), ctx.pub, (p) => m(p) > 0) : null;
    },
    heuresDeck(ctx) {
      const p = pick(ctx.pub.filter((x) => somme(jeux(x), (g) => g.deck) >= 60));
      return p && nombre(t('Combien d\'heures {nom} a sur Steam Deck ?', 'How many hours does {nom} have on Steam Deck?', { nom: p.name }), enH(somme(jeux(p), (g) => g.deck)), { unit: 'h', joueurs: [p] });
    },
    pourcentDeck(ctx) {
      const p = pick(ctx.pub.filter((x) => somme(jeux(x), (g) => g.deck) >= 60));
      return p && nombre(t('Quel % de son temps {nom} passe sur Steam Deck ?', 'What % of their playtime does {nom} spend on Steam Deck?', { nom: p.name }), round(100 * somme(jeux(p), (g) => g.deck) / p.minutes), { tol: TOL_POURCENT, unit: '%', joueurs: [p] });
    },
  },

  bibliotheque: {
    collectionneur: (ctx) => quiLePlus(t('Qui possède le plus de jeux ?', 'Who owns the most games?'), ctx.pub, (p) => p.games.size, (v) => quantite(v, 'jeu')),
    quiPossede(ctx) {
      const id = pick(partage([...ctx.connus, ...shuffle([...ctx.safe.keys()]).slice(0, 10)], (x) => ctx.pub.filter((p) => p.games.has(x)).length, ctx.pub.length));
      return id && quiParmi(t('Qui possède {jeu} ?', 'Who owns {jeu}?', { jeu: nom(ctx, id) }), ctx.pub, (p) => p.games.has(id));
    },
    possedeLequel(ctx) {
      const p = pick(ctx.pub);
      const g = p && unJeuDe(ctx, p);
      return g && quelJeu(ctx, t('Lequel de ces jeux {nom} possède ?', 'Which of these games does {nom} own?', { nom: p.name }), g.appid, proches(ctx, g.appid, leurresGroupe(ctx, (id) => p.games.has(id))), { joueurs: [p.id] });
    },
    possedePas(ctx) {
      const p = pick(ctx.pub);
      const id = p && leurresGroupe(ctx, (x) => p.games.has(x))[0];
      return id && quelJeu(ctx, t('Lequel de ces jeux {nom} ne possède PAS ?', 'Which of these games does {nom} NOT own?', { nom: p.name }), id, proches(ctx, id, peuJoues(ctx, p)), { joueurs: [p.id] });
    },
    seulPossesseur(ctx) {
      if (ctx.pub.length < 3) return null;
      const id = pick([...ctx.safe.keys()].filter((x) => ctx.pub.filter((p) => p.games.has(x)).length === 1));
      return id && quiLePlus(t('Qui est la seule personne du groupe à posséder {jeu} ?', 'Who is the only person in the group who owns {jeu}?', { jeu: nom(ctx, id) }), ctx.pub, (p) => (p.games.has(id) ? 1 : 0), (v) => (v ? t('possède le jeu', 'owns the game') : t('non', 'no')));
    },
    jeuLePlusPossede(ctx) {
      const n = (id) => ctx.pub.filter((p) => p.games.has(id)).length;
      return ctx.pub.length >= 3 ? jeuMax(ctx, t('Lequel de ces jeux est possédé par le plus de joueurs du groupe ?', 'Which of these games is owned by the most players in the group?'), [...ctx.safe.keys()].filter((id) => n(id) > 0), n, (id) => quantite(n(id), 'joueur')) : null;
    },
    duoJeux: (ctx) => quelDuo(ctx, t('Quel duo a le plus de jeux en commun ?', 'Which pair has the most games in common?'), communs, (v) => t('{n} en commun', '{n} in common', { n: quantite(v, 'jeu') })),
    touriste: (ctx) => quiLePlus(t('Qui a le plus de jeux lancés, puis abandonnés avant 1 h ?', 'Who has the most games launched, then dropped within an hour?'), ctx.pub, (p) => jeux(p).filter((g) => g.minutes > 0 && g.minutes < 60).length, (v) => quantite(v, 'jeu')),
    pileDeLaHonte: (ctx) => quiLePlus(t('Qui a la plus grande part de jeux jamais lancés ?', 'Who has the largest share of games never launched?'),
      ctx.pub.filter((p) => p.games.size >= 10), (p) => round(100 * jeux(p).filter((g) => !g.minutes).length / p.games.size), enPct),
    possedeJamaisLance(ctx) {
      const id = pick([...ctx.safe.keys()].filter((x) => ctx.pub.some((p) => p.games.get(x)?.minutes === 0)));
      return id && quiParmi(t('Qui possède {jeu} sans l\'avoir jamais lancé ?', 'Who owns {jeu} but has never launched it?', { jeu: nom(ctx, id) }), ctx.pub, (p) => p.games.get(id)?.minutes === 0,
        (p) => (!p.games.has(id) ? t('ne l\'a pas', 'does not own it') : p.games.get(id).minutes ? enHeures(round(p.games.get(id).minutes / 6) / 10) : t('jamais lancé', 'never launched')));
    },
    nbJeux(ctx) {
      const p = pick(ctx.pub);
      return p && nombre(t('Combien de jeux {nom} possède ?', 'How many games does {nom} own?', { nom: p.name }), p.games.size, { unit: 'jeu', joueurs: [p] });
    },
    coopCommun(ctx) {
      const d = deuxJoueurs(ctx.pub);
      if (!d) return null;
      const ensemble = (id) => d.every((p) => p.games.has(id));
      const id = pick([...ctx.safe].filter(([x, i]) => i.coop && ensemble(x)).map(([x]) => x));
      const faux = [...ctx.safe].filter(([x, i]) => i.coop && !ensemble(x)).map(([x]) => x);
      const qui = (x) => { const l = d.filter((p) => p.games.has(x)); return l.length === 2 ? t('les deux', 'both') : l[0]?.name || t('aucun des deux', 'neither'); };
      return id && quelJeu(ctx, t('Quel jeu coop {a} et {b} possèdent tous les deux ?', 'Which co-op game do both {a} and {b} own?', { a: d[0].name, b: d[1].name }), id, proches(ctx, id, faux), { joueurs: ids(d), valeur: qui });
    },
    communsTous(ctx) {
      if (ctx.pub.length < 3) return null;
      const n = [...ctx.pub[0].games.keys()].filter((id) => ctx.pub.every((p) => p.games.has(id))).length;
      const qui = ctx.pub.length === ctx.players.length ? t('tous les joueurs', 'all players') : ctx.pub.map((p) => p.name).join(', ');
      return nombre(t('Combien de jeux {qui} ont en commun ?', 'How many games do {qui} have in common?', { qui }), n, { unit: 'jeu', joueurs: ctx.pub });
    },
    communsDuo(ctx) {
      const d = deuxJoueurs(ctx.pub);
      return d && nombre(t('Combien de jeux {a} et {b} ont en commun ?', 'How many games do {a} and {b} have in common?', { a: d[0].name, b: d[1].name }), communs(...d), { unit: 'jeu', joueurs: d });
    },
    jamaisLances(ctx) {
      const p = pick(ctx.pub);
      return p && nombre(t('Combien de jeux {nom} n\'a jamais lancés ?', 'How many games has {nom} never launched?', { nom: p.name }), jeux(p).filter((g) => !g.minutes).length, { unit: 'jeu', joueurs: [p] });
    },
  },

  activite: {
    accro: (ctx) => quiLePlus(t('Qui a le plus joué ces 2 dernières semaines ?', 'Who has played the most in the last 2 weeks?'), ctx.pub, heures2w, enHeures),
    quiRecemment(ctx) {
      const list = ctx.pub.filter((p) => p.recents);
      const id = pick([...new Set(list.flatMap((p) => p.recents.map((g) => g.appid)))].filter((x) => ctx.safe.has(x)));
      return id && quiParmi(t('Qui a joué à {jeu} ces 2 dernières semaines ?', 'Who has played {jeu} in the last 2 weeks?', { jeu: nom(ctx, id) }), list, (p) => p.recents.some((g) => g.appid === id));
    },
    jeuRecent(ctx) {
      const n = (id) => ctx.pub.filter((p) => p.recents?.some((g) => g.appid === id)).length;
      return jeuMax(ctx, t('Lequel de ces jeux a été joué par le plus de joueurs du groupe ces 2 dernières semaines ?', 'Which of these games was played by the most players in the group in the last 2 weeks?'), leurresGroupe(ctx).slice(0, 40), n, (id) => quantite(n(id), 'joueur'));
    },
    dernierLance(ctx) {
      const p = pick(ctx.pub);
      const tri = p ? jeux(p).filter((g) => g.lastPlayed > 86400).sort((a, b) => b.lastPlayed - a.lastPlayed) : [];
      if (tri.length < 4) return null;
      return quelJeu(ctx, t('Quel jeu {nom} a lancé en dernier ?', 'Which game did {nom} launch last?', { nom: p.name }), tri[0].appid, shuffle(tri.slice(1, 6).map((g) => g.appid)),
        { joueurs: [p.id], valeur: (id) => jourMoisAnnee(p.games.get(id).lastPlayed) });
    },
    lancePlusRecemment(ctx) {
      const a = (p, id) => (p.games.get(id)?.lastPlayed > 86400 ? p.games.get(id).lastPlayed : NaN);
      const id = pick(ctx.connus.filter((x) => ctx.pub.filter((p) => a(p, x)).length >= 2));
      return id && quiLePlus(t('Qui a lancé {jeu} le plus récemment ?', 'Who launched {jeu} most recently?', { jeu: nom(ctx, id) }), ctx.pub, (p) => a(p, id), jourMoisAnnee);
    },
    jeuPrete(ctx) {
      const list = ctx.pub.filter((p) => p.recents);
      const test = (p) => p.recents.some((g) => !p.games.has(g.appid));
      return list.some(test) ? quiParmi(t('Qui a joué récemment à un jeu absent de sa bibliothèque (partage familial, week-end gratuit) ?', 'Who has recently played a game that is not in their library (family sharing, free weekend)?'), list, test) : null;
    },
    enCeMoment(ctx) {
      const p = pick(ctx.players.filter((x) => x.enCours && ctx.safe.has(x.enCours)));
      return p && quelJeu(ctx, t('À quoi {nom} joue en ce moment ?', 'What is {nom} playing right now?', { nom: p.name }), p.enCours, [...autresJeuxDe(ctx, p), ...leurresGroupe(ctx)], { joueurs: [p.id] });
    },
    heures2sem(ctx) {
      const p = pick(ctx.pub.filter((x) => heures2w(x) >= 1));
      return p && nombre(t('Combien d\'heures {nom} a jouées ces 2 dernières semaines ?', 'How many hours has {nom} played in the last 2 weeks?', { nom: p.name }), heures2w(p), { unit: 'h', joueurs: [p] });
    },
    nbJeux2sem(ctx) {
      const p = pick(ctx.pub.filter((x) => x.recents?.length));
      return p && nombre(t('Combien de jeux différents {nom} a lancés ces 2 dernières semaines ?', 'How many different games has {nom} launched in the last 2 weeks?', { nom: p.name }), p.recents.length, { unit: 'jeu', joueurs: [p] });
    },
    joursDepuis(ctx) {
      const p = pick(ctx.pub);
      const g = p && unJeuDe(ctx, p, (x) => x.lastPlayed > 86400 && x.minutes >= 60);
      return g && nombre(t('Il y a combien de jours {nom} a lancé {jeu} pour la dernière fois ?', 'How many days ago did {nom} last launch {jeu}?', { nom: p.name, jeu: nom(ctx, g.appid) }),
        Math.max(0, Math.floor((ctx.maintenant - g.lastPlayed) / 86400)), { unit: 'jour', joueurs: [p] });
    },
  },

  wishlist: {
    reveur: (ctx) => quiLePlus(t('Qui a la plus longue wishlist ?', 'Who has the longest wishlist?'), ctx.players.filter((p) => p.wishlist), (p) => p.wishlist.length, (v) => quantite(v, 'jeu')),
    quiWishlist(ctx) {
      const list = ctx.players.filter((p) => p.wishlist);
      const id = pick([...new Set(list.flatMap((p) => p.wishlist.map((w) => w.appid)))].filter((x) => ctx.safe.has(x)));
      return id && quiParmi(t('Qui a {jeu} dans sa wishlist ?', 'Who has {jeu} on their wishlist?', { jeu: nom(ctx, id) }), list, (p) => p.wishlist.some((w) => w.appid === id));
    },
    wishlistLequel(ctx) {
      const p = pick(ctx.players.filter((x) => x.wishlist));
      const w = p && pick(p.wishlist.filter((x) => ctx.safe.has(x.appid)));
      if (!w) return null;
      const siens = new Set(p.wishlist.map((x) => x.appid));
      return quelJeu(ctx, t('Lequel de ces jeux est dans la wishlist de {nom} ?', 'Which of these games is on {nom}\'s wishlist?', { nom: p.name }), w.appid, proches(ctx, w.appid, leurresGroupe(ctx, (id) => siens.has(id) || p.games.has(id))), { joueurs: [p.id] });
    },
    jeuWishlist(ctx) {
      const n = (id) => ctx.players.filter((p) => p.wishlist?.some((w) => w.appid === id)).length;
      const tous = [...new Set(ctx.players.flatMap((p) => (p.wishlist || []).map((w) => w.appid)))].filter((id) => ctx.safe.has(id));
      const top = shuffle(tous.filter((id) => n(id) >= 2))[0];
      return top ? quelJeu(ctx, t('Lequel de ces jeux apparaît dans le plus de wishlists du groupe ?', 'Which of these games is on the most wishlists in the group?'), top, shuffle(tous.filter((id) => n(id) < n(top))), { valeur: (id) => quantite(n(id), 'wishlist') }) : null;
    },
    possedeSouhait(ctx) {
      const p = pick(ctx.players.filter((x) => x.wishlist));
      const w = p && pick(p.wishlist.filter((x) => ctx.safe.has(x.appid) && ctx.pub.some((y) => y !== p && y.games.has(x.appid))));
      const q = w && quiParmi(t('Qui possède déjà {jeu}, que {nom} a dans sa wishlist ?', 'Who already owns {jeu}, which is on {nom}\'s wishlist?', { jeu: nom(ctx, w.appid), nom: p.name }), ctx.pub.filter((x) => x !== p), (x) => x.games.has(w.appid));
      return q && { ...q, joueurs: [p.id] };
    },
    numeroUn(ctx) { // seulement si la wishlist a été classée (rang 0 : jeu jamais classé)
      const p = pick(ctx.players.filter((x) => x.wishlist?.some((w) => w.rang > 0)));
      const tri = p ? p.wishlist.filter((w) => w.rang > 0).sort((a, b) => a.rang - b.rang) : [];
      if (tri.length < 4 || tri[0].rang === tri[1].rang) return null;
      return quelJeu(ctx, t('Quel jeu est en tête de la wishlist de {nom} ?', 'Which game is at the top of {nom}\'s wishlist?', { nom: p.name }), tri[0].appid, shuffle(tri.slice(1, 9).map((w) => w.appid)),
        { joueurs: [p.id], valeur: (id) => t('n° {n}', 'No. {n}', { n: 1 + tri.findIndex((w) => w.appid === id) }) });
    },
    nbWishlist(ctx) {
      const p = pick(ctx.players.filter((x) => x.wishlist));
      return p && nombre(t('Combien de jeux y a-t-il dans la wishlist de {nom} ?', 'How many games are on {nom}\'s wishlist?', { nom: p.name }), p.wishlist.length, { unit: 'jeu', joueurs: [p] });
    },
    anneeWishlist(ctx) {
      const p = pick(ctx.players.filter((x) => x.wishlist));
      const w = p && pick(p.wishlist.filter((x) => ctx.safe.has(x.appid) && x.ajout > 0));
      return w && enAnnee(t('En quelle année {nom} a ajouté {jeu} à sa wishlist ?', 'In what year did {nom} add {jeu} to their wishlist?', { nom: p.name, jeu: nom(ctx, w.appid) }), w.ajout, [p]);
    },
  },

  bans: { // ctx.bans n'existe que si TOUT le monde a donné son accord
    quiBanni: (ctx) => (ctx.bans && ctx.players.every((p) => ctx.bans.has(p.steamid))
      ? quiParmi(t('Qui a déjà reçu au moins un ban (VAC ou jeu) ?', 'Who has ever received at least one ban (VAC or game ban)?'), ctx.players, (p) => ctx.bans.get(p.steamid).nombre > 0) : null),
    nbBans: (ctx) => (ctx.bans && ctx.players.every((p) => ctx.bans.has(p.steamid))
      ? nombre(t('Combien de bans (VAC + jeu) le groupe cumule ?', 'How many bans (VAC + game bans) does the group have in total?'), somme(ctx.players, (p) => ctx.bans.get(p.steamid).nombre), { joueurs: ctx.players }) : null),
    joursBan(ctx) {
      const p = ctx.bans && pick(ctx.players.filter((x) => ctx.bans.get(x.steamid)?.nombre > 0));
      return p && nombre(t('À combien de jours remonte le dernier ban de {nom} ?', 'How many days ago was {nom}\'s last ban?', { nom: p.name }), ctx.bans.get(p.steamid).jours, { unit: 'jour', joueurs: [p] });
    },
  },

  profil: {
    veteran: (ctx) => quiLePlus(t('Qui a le compte Steam le plus ancien ?', 'Who has the oldest Steam account?'), ctx.players.filter((p) => p.created), (p) => p.created, moisAnnee, true),
    petitNouveau: (ctx) => quiLePlus(t('Qui a le compte Steam le plus récent ?', 'Who has the newest Steam account?'), ctx.players.filter((p) => p.created), (p) => p.created, moisAnnee),
    niveauMax: (ctx) => quiLePlus(t('Qui a le niveau Steam le plus élevé ?', 'Who has the highest Steam level?'), ctx.players.filter((p) => p.level !== null), (p) => p.level, (v) => t('niveau {v}', 'level {v}', { v })),
    plusBadges: (ctx) => quiLePlus(t('Qui a le plus de badges Steam ?', 'Who has the most Steam badges?'), ctx.players.filter((p) => p.badges !== null), (p) => p.badges, (v) => quantite(v, 'badge')),
    anneeCreation(ctx) {
      const p = pick(ctx.players.filter((x) => x.created));
      return p && enAnnee(t('En quelle année {nom} a créé son compte Steam ?', 'In what year did {nom} create their Steam account?', { nom: p.name }), p.created, [p]);
    },
    niveau(ctx) {
      const p = pick(ctx.players.filter((x) => x.level !== null));
      return p && nombre(t('Quel est le niveau Steam de {nom} ?', 'What is {nom}\'s Steam level?', { nom: p.name }), p.level, { joueurs: [p] });
    },
    nbBadges(ctx) {
      const p = pick(ctx.players.filter((x) => x.badges !== null));
      return p && nombre(t('Combien de badges Steam {nom} possède ?', 'How many Steam badges does {nom} have?', { nom: p.name }), p.badges, { unit: 'badge', joueurs: [p] });
    },
    badgeFavori(ctx) {
      const p = pick(ctx.players.filter((x) => ctx.safe.has(x.badgeFavori)));
      return p && quelJeu(ctx, t('De quel jeu vient le badge favori de {nom} ?', 'Which game is {nom}\'s favorite badge from?', { nom: p.name }), p.badgeFavori,
        proches(ctx, p.badgeFavori, [...p.games.keys(), ...ctx.connus]), { joueurs: [p.id] });
    },
    xp(ctx) {
      const p = pick(ctx.players.filter((x) => x.xp !== null));
      return p && nombre(t('Combien {nom} a d\'XP Steam ?', 'How much Steam XP does {nom} have?', { nom: p.name }), p.xp, { unit: 'XP', joueurs: [p] });
    },
  },

  amis: { // seulement des nombres ou des liens entre joueurs présents
    papillon: (ctx) => quiLePlus(t('Qui a le plus d\'amis Steam ?', 'Who has the most Steam friends?'), ctx.players.filter((p) => p.friends), (p) => p.friends.size, (v) => quantite(v, 'ami')),
    amiAvecTous(ctx) {
      if (ctx.players.length < 3 || ctx.players.filter((p) => !p.friends).length > 1) return null; // sinon un lien peut nous échapper
      const n = (p) => ctx.players.filter((x) => x !== p && sontAmis(p, x)).length;
      const q = quiParmi(t('Qui est ami Steam avec tous les autres joueurs de la partie ?', 'Who is Steam friends with every other player in the game?'), ctx.players, (p) => n(p) === ctx.players.length - 1, (p) => t('{n} sur {total}', '{n} out of {total}', { n: n(p), total: ctx.players.length - 1 }));
      return { ...q, joueurs: ids(ctx.players) };
    },
    duoAncien: (ctx) => quelDuo(ctx, t('Quel duo est ami sur Steam depuis le plus longtemps ?', 'Which pair has been friends on Steam the longest?'), (a, b) => amisDepuis(a, b) ?? NaN, jourMoisAnnee, true),
    ajoutRecent(ctx) {
      const p = pick(ctx.players.filter((x) => ctx.players.filter((y) => y !== x && amisDepuis(x, y)).length >= 2));
      const q = p && quiLePlus(t('Parmi les joueurs présents, qui est l\'ami Steam le plus récent de {nom} ?', 'Among the players here, who is {nom}\'s most recent Steam friend?', { nom: p.name }), ctx.players.filter((x) => x !== p), (x) => amisDepuis(p, x) ?? NaN, jourMoisAnnee);
      return q && { ...q, joueurs: [...q.joueurs, p.id] };
    },
    duoAmis: (ctx) => quelDuo(ctx, t('Quel duo a le plus d\'amis Steam en commun ?', 'Which pair has the most Steam friends in common?'), amisCommuns, (v) => t('{n} en commun', '{n} in common', { n: quantite(v, 'ami') })),
    nbAmis(ctx) {
      const p = pick(ctx.players.filter((x) => x.friends));
      return p && nombre(t('Combien {nom} a d\'amis Steam ?', 'How many Steam friends does {nom} have?', { nom: p.name }), p.friends.size, { unit: 'ami', joueurs: [p] });
    },
    anneeAmitie(ctx) {
      const d = pick(ctx.players.flatMap((a, i) => ctx.players.slice(i + 1).filter((b) => amisDepuis(a, b)).map((b) => [a, b])));
      return d && enAnnee(t('En quelle année {a} et {b} sont devenus amis sur Steam ?', 'In what year did {a} and {b} become friends on Steam?', { a: d[0].name, b: d[1].name }), amisDepuis(...d), d);
    },
    amisCommuns(ctx) {
      const d = deuxJoueurs(ctx.players.filter((p) => p.friends));
      return d && nombre(t('Combien d\'amis Steam {a} et {b} ont en commun ?', 'How many Steam friends do {a} and {b} have in common?', { a: d[0].name, b: d[1].name }), amisCommuns(...d), { unit: 'ami', joueurs: d });
    },
  },

  succes: {
    chasseur(ctx) {
      if (!ctx.succes.length) return null;
      const siens = (p) => ctx.succes.filter((x) => x.joueurs.has(p.steamid)); // chacun est jugé sur les jeux qu'il a
      const list = ctx.pub.filter((p) => siens(p).length);
      return quiLePlus(t('Qui a débloqué la plus grande part des succès sur {jeux} ?', 'Who has unlocked the largest share of achievements in {jeux}?', { jeux: deux((l) => ctx.succes.map((x) => nom(ctx, x.appid)[l]).join(', ')) }),
        list, (p) => round(100 * somme(siens(p), (x) => x.joueurs.get(p.steamid).size) / somme(siens(p), (x) => x.liste.length)), enPct);
    },
    quiSucces(ctx) {
      const x = pick(ctx.succes);
      const list = x ? ctx.pub.filter((p) => x.joueurs.has(p.steamid)) : [];
      const a = x && pick(partage(x.liste, (y) => list.filter((p) => x.joueurs.get(p.steamid).has(y.id)).length, list.length));
      return a && quiParmi(t('Qui a débloqué le succès « {succes} » sur {jeu} ?', 'Who has unlocked the “{succes}” achievement in {jeu}?', { succes: { fr: a.nom, en: a.nomEn }, jeu: nom(ctx, x.appid) }), list, (p) => x.joueurs.get(p.steamid).has(a.id));
    },
    centPourCent(ctx) {
      const x = pick(ctx.succes);
      const list = x ? ctx.pub.filter((p) => x.joueurs.has(p.steamid)) : [];
      return quiParmi(x && t('Qui a 100 % des succès sur {jeu} ?', 'Who has 100% of the achievements in {jeu}?', { jeu: nom(ctx, x.appid) }), list, (p) => x.joueurs.get(p.steamid).size >= x.liste.length,
        (p) => enPct(Math.floor(100 * x.joueurs.get(p.steamid).size / x.liste.length)));
    },
    plusRare(ctx) {
      const x = pick(ctx.succes);
      const list = x ? ctx.pub.filter((p) => x.joueurs.has(p.steamid)) : [];
      const min = (p) => Math.min(...x.liste.filter((a) => a.pct !== null && x.joueurs.get(p.steamid).has(a.id)).map((a) => a.pct));
      return x && quiLePlus(t('Qui possède le succès le plus rare de {jeu} ?', 'Who has the rarest achievement in {jeu}?', { jeu: nom(ctx, x.appid) }), list, min, (v) => t('{n} des joueurs', '{n} of players', { n: enPct(v) }), true);
    },
    pourcentSucces(ctx) {
      const x = pick(ctx.succes);
      const p = x && pick(ctx.pub.filter((y) => x.joueurs.has(y.steamid)));
      return p && nombre(t('Quel % des succès de {jeu} {nom} a débloqués ?', 'What % of the achievements in {jeu} has {nom} unlocked?', { jeu: nom(ctx, x.appid), nom: p.name }), round(100 * x.joueurs.get(p.steamid).size / x.liste.length), { tol: TOL_POURCENT, unit: '%', joueurs: [p] });
    },
    pourcentMonde(ctx) {
      const x = pick(ctx.succes);
      const a = x && pick(x.liste.filter((y) => y.pct !== null));
      return a && nombre(t('Quel % des joueurs Steam a débloqué « {succes} » sur {jeu} ?', 'What % of Steam players have unlocked “{succes}” in {jeu}?', { succes: { fr: a.nom, en: a.nomEn }, jeu: nom(ctx, x.appid) }), round(a.pct), { tol: TOL_POURCENT, unit: '%' });
    },
    premierSucces(ctx) {
      const x = pick(ctx.succes);
      const dates = (p) => [...x.joueurs.get(p.steamid).values()].filter((t) => t > 0);
      const p = x && pick(ctx.pub.filter((y) => x.joueurs.has(y.steamid) && dates(y).length));
      return p && enAnnee(t('En quelle année {nom} a débloqué son premier succès sur {jeu} ?', 'In what year did {nom} unlock their first achievement in {jeu}?', { nom: p.name, jeu: nom(ctx, x.appid) }), Math.min(...dates(p)), [p]);
    },
  },

  kills: {
    plusKills(ctx) {
      const k = pick(ctx.kills);
      const v = k && new Map(k.lignes.map((l) => [l.p, l.v]));
      return k && quiLePlus(t('Qui a le plus de kills sur {jeu} ?', 'Who has the most kills in {jeu}?', { jeu: nom(ctx, k.appid) }), k.lignes.map((l) => l.p), (p) => v.get(p), (x) => quantite(x, 'kill'));
    },
    nbKills(ctx) {
      const k = pick(ctx.kills);
      const l = k && pick(k.lignes);
      return l && nombre(t('Combien de kills {nom} a sur {jeu} ?', 'How many kills does {nom} have in {jeu}?', { nom: l.p.name, jeu: nom(ctx, k.appid) }), l.v, { unit: 'kill', joueurs: [l.p] });
    },
    killsGroupe(ctx) {
      const k = pick(ctx.kills.filter((x) => x.tous));
      return k && nombre(t('Combien de kills le groupe cumule sur {jeu} ?', 'How many kills does the group have in {jeu} in total?', { jeu: nom(ctx, k.appid) }), somme(k.lignes, (l) => l.v), { unit: 'kill', joueurs: k.lignes.map((l) => l.p) });
    },
  },

  genres: {
    plusHeuresTag(ctx) {
      const tag = tagPartage(ctx);
      return tag && quiLePlus(t('Qui a le plus d\'heures sur des jeux « {tag} » ?', 'Who has the most hours in “{tag}” games?', { tag: etiquette(ctx, tag) }), ctx.pub, (p) => enH(minutesTag(p, tag)), enHeures);
    },
    plusJeuxTag(ctx) {
      const tag = tagPartage(ctx);
      return tag && quiLePlus(t('Qui possède le plus de jeux « {tag} » ?', 'Who owns the most “{tag}” games?', { tag: etiquette(ctx, tag) }), ctx.pub, (p) => p.tags.get(tag)?.jeux || 0, (v) => quantite(v, 'jeu'));
    },
    jeuTagPrefere(ctx) {
      const tag = tagPartage(ctx);
      const p = tag && pick(ctx.pub.filter((x) => minutesTag(x, tag) >= 60));
      if (!p) return null;
      const tri = jeux(p).filter((g) => ctx.safe.get(g.appid)?.tags.includes(tag)).sort((a, b) => b.minutes - a.minutes);
      if (tri.length < 4 || tri[0].minutes === tri[1].minutes) return null;
      return quelJeu(ctx, t('Quel est le jeu « {tag} » le plus joué de {nom} ?', 'What is {nom}\'s most played “{tag}” game?', { tag: etiquette(ctx, tag), nom: p.name }), tri[0].appid, shuffle(tri.slice(1, 6).map((g) => g.appid)),
        { joueurs: [p.id], valeur: (id) => enHeures(enH(minutesSur(p, id))) });
    },
    tagPrefere(ctx) {
      const p = pick(ctx.pub);
      const tri = p ? [...p.tags].filter(([t]) => frequence(ctx, t) < 0.35).sort((a, b) => b[1].minutes - a[1].minutes) : []; // sans « Jeu solo » ou « Action », qui gagnent toujours
      if (tri.length < 6) return null;
      const h = (e) => enH(e[1].minutes);
      const suivants = shuffle(tri.slice(1).filter((e) => h(e) < h(tri[0])).slice(0, 6)).slice(0, 3); // les genres juste derrière
      return quelMot(t('Sur quel type de jeux {nom} a passé le plus de temps ?', 'Which type of game has {nom} spent the most time on?', { nom: p.name }), etiquette(ctx, tri[0][0]), suivants.map(([x]) => etiquette(ctx, x)), [p.id],
        [tri[0], ...suivants].map((e) => ({ label: etiquette(ctx, e[0]), value: enHeures(h(e)) })));
    },
    jamaisTag(ctx) {
      const tag = pick(partage([...new Set(ctx.pub.flatMap((p) => [...p.tags.keys()]))], (x) => ctx.pub.filter((p) => minutesTag(p, x)).length, ctx.pub.length)); // « Multijoueur » : tout le monde y a joué
      return tag && quiParmi(t('Qui n\'a jamais joué à un jeu « {tag} » ?', 'Who has never played a “{tag}” game?', { tag: etiquette(ctx, tag) }), ctx.pub, (p) => minutesTag(p, tag) === 0, (p) => (minutesTag(p, tag) ? enHeures(round(minutesTag(p, tag) / 6) / 10) : t('jamais', 'never')));
    },
    explorateur: (ctx) => quiLePlus(t('Qui a joué au plus grand nombre de genres différents ?', 'Who has played the widest range of genres?'), ctx.pub, (p) => [...p.tags.values()].filter((e) => e.minutes >= 60).length, (v) => quantite(v, 'genre')),
    freeToPlayer: (ctx) => quiLePlus(t('Qui a le plus d\'heures sur des jeux gratuits ?', 'Who has the most hours in free games?'), ctx.pub, (p) => enH(somme(jeux(p).filter((g) => ctx.safe.get(g.appid)?.gratuit), (g) => g.minutes)), enHeures),
    nostalgique(ctx) {
      const vieux = (g) => { const d = ctx.safe.get(g.appid)?.sortie; return d && annee(d) < 2010; };
      return quiLePlus(t('Qui a le plus d\'heures sur des jeux sortis avant 2010 ?', 'Who has the most hours in games released before 2010?'), ctx.pub, (p) => enH(somme(jeux(p).filter(vieux), (g) => g.minutes)), enHeures);
    },
    fanStudio(ctx) {
      const par = new Map(ctx.pub.map((p) => [p, studiosDe(ctx, p)]));
      const st = pick([...new Set(ctx.pub.flatMap((p) => [...par.get(p).keys()]))].filter((x) => ctx.pub.filter((p) => (par.get(p).get(x) || 0) >= 60).length >= 2));
      return st && quiLePlus(t('Qui a le plus d\'heures sur les jeux de {studio} ?', 'Who has the most hours in games by {studio}?', { studio: st }), ctx.pub, (p) => enH(par.get(p).get(st) || 0), enHeures);
    },
    studioPrefere(ctx) {
      const p = pick(ctx.pub);
      const tri = p ? [...studiosDe(ctx, p)].sort((a, b) => b[1] - a[1]) : [];
      if (tri.length < 4 || tri[0][1] === tri[1][1]) return null;
      return quelMot(t('Quel studio {nom} a le plus joué ?', 'Which studio\'s games has {nom} played the most?', { nom: p.name }), tri[0][0], shuffle(tri.slice(1, 6)).map(([x]) => x), [p.id], [{ label: tri[0][0], value: enHeures(enH(tri[0][1])) }]);
    },
    plusHeuresCoop: (ctx) => quiLePlus(t('Qui a le plus d\'heures sur des jeux jouables en coop ?', 'Who has the most hours in games with co-op?'), ctx.pub, (p) => enH(minutesCoop(ctx, p)), enHeures),
    pourcentCoop(ctx) {
      const p = pick(ctx.pub.filter((x) => minutesCoop(ctx, x) >= 60));
      return p && nombre(t('Quel % de son temps {nom} passe sur des jeux jouables en coop ?', 'What % of their playtime does {nom} spend on games with co-op?', { nom: p.name }), round(100 * minutesCoop(ctx, p) / dureeTag(ctx, p)), { tol: TOL_POURCENT, unit: '%', joueurs: [p] });
    },
    heuresTag(ctx) {
      const tag = tagPartage(ctx);
      const p = tag && pick(ctx.pub.filter((x) => minutesTag(x, tag) >= 60));
      return p && nombre(t('Combien d\'heures {nom} a passées sur des jeux « {tag} » ?', 'How many hours has {nom} spent on “{tag}” games?', { nom: p.name, tag: etiquette(ctx, tag) }), enH(minutesTag(p, tag)), { unit: 'h', joueurs: [p] });
    },
    pourcentTag(ctx) {
      const tag = tagPartage(ctx);
      const p = tag && pick(ctx.pub.filter((x) => minutesTag(x, tag) >= 60));
      return p && nombre(t('Quel % de son temps {nom} passe sur des jeux « {tag} » ?', 'What % of their playtime does {nom} spend on “{tag}” games?', { nom: p.name, tag: etiquette(ctx, tag) }), round(100 * minutesTag(p, tag) / dureeTag(ctx, p)), { tol: TOL_POURCENT, unit: '%', joueurs: [p] });
    },
  },

  culture: {
    sortiDernier: (ctx) => jeuMax(ctx, t('Lequel de ces jeux est sorti en dernier ?', 'Which of these games was released last?'), ctx.generaux.filter((id) => dateADeviner(ctx.safe.get(id))), (id) => ctx.safe.get(id).sortie, (id) => String(annee(ctx.safe.get(id).sortie))),
    topSteam: (ctx) => jeuMax(ctx, t('Lequel de ces jeux est le mieux classé dans le top 100 des jeux les plus joués de Steam ?', 'Which of these games ranks highest in Steam\'s top 100 most played games?'), ctx.generaux.filter((id) => ctx.top.has(id)), (id) => ctx.top.get(id), (id) => t('n° {n}', '#{n}', { n: ctx.top.get(id) }), true),
    sortiPremier: (ctx) => jeuMax(ctx, t('Lequel de ces jeux est sorti en premier ?', 'Which of these games was released first?'), ctx.generaux.filter((id) => dateADeviner(ctx.safe.get(id))), (id) => ctx.safe.get(id).sortie, (id) => String(annee(ctx.safe.get(id).sortie)), true),
    quelStudio(ctx) {
      const id = pick(ctx.generaux.filter((x) => studioADeviner(ctx.safe.get(x))));
      if (!id) return null;
      const [st] = ctx.safe.get(id).studios;
      const faux = proches(ctx, id, [...ctx.generaux, ...ctx.safe.keys()]).map((x) => ctx.safe.get(x).studios[0]).filter((x) => x && !memeStudio(x, st));
      return quelMot(t('Quel studio a développé {jeu} ?', 'Which studio developed {jeu}?', { jeu: nom(ctx, id) }), st, faux, []);
    },
    gratuits(ctx) {
      const libres = shuffle(ctx.generaux.filter((id) => ctx.safe.get(id).gratuit)).slice(0, 1 + crypto.randomInt(2));
      if (!libres.length) return null;
      const quatre = [...libres, ...proches(ctx, libres[0], ctx.generaux.filter((id) => ctx.safe.get(id).prix))].slice(0, 4); // des jeux payants qui ressemblent à des gratuits
      if (quatre.length < 4) return null;
      const bons = quatre.filter((id) => ctx.safe.get(id).gratuit);
      return {
        type: 'qcm', multi: true, text: t('Lesquels de ces jeux sont gratuits ?', 'Which of these games are free?'), joueurs: [],
        options: [...shuffle(quatre).map((id) => ({ id: 'g' + id, label: nom(ctx, id) })), { id: NONE, label: AUCUN }],
        answers: bons.length ? bons.map((id) => 'g' + id) : [NONE],
        reveal: quatre.map((id) => ({ label: nom(ctx, id), value: ctx.safe.get(id).gratuit ? t('gratuit', 'free') : euros(ctx.safe.get(id).prix) })),
      };
    },
    plusConnectes: (ctx) => jeuMax(ctx, t('Lequel de ces jeux a le plus de joueurs connectés en ce moment ?', 'Which of these games has the most players online right now?'), [...ctx.enLigne.keys()], (id) => ctx.enLigne.get(id), (id) => quantite(ctx.enLigne.get(id), 'joueur')),
    anneeSortie(ctx) {
      const id = pick(ctx.connus.filter((x) => dateADeviner(ctx.safe.get(x))));
      return id && enAnnee(t('En quelle année {jeu} est sorti (accès anticipé compris) ?', 'In what year was {jeu} released (early access included)?', { jeu: nom(ctx, id) }), ctx.safe.get(id).sortie);
    },
    jeuCoop(ctx) {
      const id = pick(ctx.generaux.filter((x) => ctx.safe.get(x).coop));
      return id && quelJeu(ctx, t('Lequel de ces jeux peut se jouer en coop ?', 'Which of these games can be played in co-op?'), id, proches(ctx, id, ctx.generaux.filter((x) => ctx.safe.get(x).coop === false)));
    },
    memeEcran(ctx) {
      const id = pick(ctx.generaux.filter((x) => ctx.safe.get(x).memeEcran));
      return id && quelJeu(ctx, t('Lequel de ces jeux peut se jouer à plusieurs sur le même écran ?', 'Which of these games can be played by several people on the same screen?'), id, proches(ctx, id, ctx.generaux.filter((x) => ctx.safe.get(x).memeEcran === false)));
    },
    metacritic(ctx) {
      const id = pick([...ctx.metacritic.keys()]);
      return id && nombre(t('Quelle est la note Metacritic de {jeu} (sur 100) ?', 'What is {jeu}\'s Metacritic score (out of 100)?', { jeu: nom(ctx, id) }), ctx.metacritic.get(id), { tol: TOL_POURCENT });
    },
    prix(ctx) {
      const id = pick(ctx.connus.filter((x) => ctx.safe.get(x).prix));
      return id && nombre(t('Combien coûte {jeu} sur Steam, hors promo ?', 'How much does {jeu} cost on Steam in euros, without discounts?', { jeu: nom(ctx, id) }), ctx.safe.get(id).prix, { tol: Math.max(5, ctx.safe.get(id).prix / 2), unit: '€' });
    },
    nbSucces(ctx) {
      const x = pick(ctx.succes);
      return x && nombre(t('Combien de succès compte {jeu} ?', 'How many achievements does {jeu} have?', { jeu: nom(ctx, x.appid) }), x.liste.length, { unit: 'succes' });
    },
    joueursEnCeMoment(ctx) {
      const id = pick([...ctx.enLigne.keys()]);
      return id && nombre(t('Combien de joueurs sont sur {jeu} en ce moment ?', 'How many players are in {jeu} right now?', { jeu: nom(ctx, id) }), ctx.enLigne.get(id), { unit: 'joueur' });
    },
  },
  devine: {
    capture(ctx) {
      const id = pick([...ctx.fiches].filter(([x, f]) => ctx.safe.has(x) && f.captures.length).map(([x]) => x));
      return id && quelJeu(ctx, t('De quel jeu vient cette image ?', 'Which game is this image from?'), id, proches(ctx, id, ctx.generaux), { capture: pick(ctx.fiches.get(id).captures) });
    },
    description(ctx) {
      const id = pick([...ctx.fiches].filter(([x, f]) => ctx.safe.has(x) && f.desc.length >= 80).map(([x]) => x));
      if (!id) return null;
      const { desc, descEn } = ctx.fiches.get(id);
      const { name, nameEn, studios } = ctx.safe.get(id);
      const texte = deux((l) => citation({ players: [] }, l === 'en' && descEn ? descEn : desc, [...motsDuTitre(name), ...motsDuTitre(nameEn), ...studios], 170));
      return quelJeu(ctx, t('À quel jeu correspond cette description ?', 'Which game does this description match?'), id, proches(ctx, id, ctx.generaux),
        { citation: { texte, source: t('Description du Store', 'Store description') } });
    },
    etiquettes(ctx) {
      const id = pick(ctx.generaux.filter((x) => ctx.safe.get(x).tags.length >= 4));
      if (!id) return null;
      const tags = ctx.safe.get(id).tags.slice(0, 4);
      const differents = proches(ctx, id, ctx.generaux.filter((x) => !tags.every((t) => ctx.safe.get(x).tags.includes(t))));
      return quelJeu(ctx, t('Quel jeu a ces 4 étiquettes principales sur Steam : {tags} ?', 'Which game has these 4 main tags on Steam: {tags}?', { tags: etiquettes(ctx, tags) }), id, differents, { valeur: (x) => etiquettes(ctx, ctx.safe.get(x).tags.slice(0, 4)) });
    },
    jeuDuStudio(ctx) {
      const id = pick(ctx.generaux.filter((x) => studioADeviner(ctx.safe.get(x))));
      const [st] = id ? ctx.safe.get(id).studios : [];
      return id && quelJeu(ctx, t('Lequel de ces jeux a été développé par {studio} ?', 'Which of these games was developed by {studio}?', { studio: st }), id, proches(ctx, id, ctx.generaux.filter((x) => !ctx.safe.get(x).studios.some((y) => memeStudio(y, st)))),
        { valeur: (x) => ctx.safe.get(x).studios[0] || t('autre studio', 'another studio') });
    },
    intrusStudio(ctx) {
      // 3 jeux de licences différentes, et un intrus qui leur ressemble : « Portal, Portal 2, Half-Life 2 et FC 25 » serait donné
      const par = new Map();
      for (const [id, i] of ctx.safe) if (studioADeviner(i)) par.set(i.studios[0], [...(par.get(i.studios[0]) || []), id]);
      for (const [st, l] of shuffle([...par])) {
        const trois = uneParSerie(ctx, shuffle(l), [], 3);
        if (trois.length < 3) continue;
        const intrus = pick([...ctx.safe].filter(([id, i]) => i.studios.length && i.note && !i.studios.some((y) => memeStudio(y, st)) && !/remaster|remake|edition/i.test(i.name) && !trois.some((x) => serie(ctx.safe.get(x).name) === serie(i.name)))
          .map(([id]) => ({ id, v: somme(trois, (x) => ressemblance(ctx, x, id)) / 3 })) // proche des trois, pas d'un seul
          .filter((x) => x.v >= INTRUS_MINI).sort((a, b) => b.v - a.v).slice(0, 4))?.id;
        if (!intrus) continue; // rien d'assez ressemblant : l'intrus sauterait aux yeux
        return quelJeu(ctx, t('Lequel de ces jeux n\'a PAS été développé par {studio} ?', 'Which of these games was NOT developed by {studio}?', { studio: st }), intrus, trois, { valeur: (x) => ctx.safe.get(x).studios[0] });
      }
      return null;
    },
  },

  notes: {
    mieuxNote: (ctx) => jeuMax(ctx, t('Lequel de ces jeux est le mieux noté par les joueurs Steam ?', 'Which of these games is rated highest by Steam players?'), notes(ctx), (id) => ctx.safe.get(id).note.pct, (id) => pctPositif(ctx, id)),
    moinsBienNote: (ctx) => jeuMax(ctx, t('Lequel de ces jeux est le moins bien noté par les joueurs Steam ?', 'Which of these games is rated lowest by Steam players?'), notes(ctx), (id) => ctx.safe.get(id).note.pct, (id) => pctPositif(ctx, id), true),
    plusEvalue: (ctx) => jeuMax(ctx, t('Lequel de ces jeux a reçu le plus d\'évaluations sur Steam ?', 'Which of these games has the most reviews on Steam?'), notes(ctx), (id) => ctx.safe.get(id).note.nb, (id) => quantite(ctx.safe.get(id).note.nb, 'evaluation')),
    pourcentPositif(ctx) {
      const id = pick(notes(ctx));
      return id && nombre(t('Quel % des évaluations de {jeu} sont positives ?', 'What % of {jeu}\'s reviews are positive?', { jeu: nom(ctx, id) }), ctx.safe.get(id).note.pct, { tol: TOL_POURCENT, unit: '%' });
    },
    plusCher: (ctx) => jeuMax(ctx, t('Lequel de ces jeux coûte le plus cher, hors promo ?', 'Which of these games costs the most, without discounts?'), ctx.generaux.filter((id) => ctx.safe.get(id).prix), (id) => ctx.safe.get(id).prix, (id) => euros(ctx.safe.get(id).prix)),
    verifieDeck(ctx) {
      const quatre = shuffle(ctx.generaux.filter((id) => ctx.safe.get(id).deck)).slice(0, 4);
      if (quatre.length < 4) return null;
      const bons = quatre.filter((id) => ctx.safe.get(id).deck === 3);
      return {
        type: 'qcm', multi: true, text: t('Lesquels de ces jeux sont « Vérifiés » sur Steam Deck ?', 'Which of these games are “Verified” on Steam Deck?'), joueurs: [],
        options: [...quatre.map((id) => ({ id: 'g' + id, label: nom(ctx, id) })), { id: NONE, label: AUCUN }],
        answers: bons.length ? bons.map((id) => 'g' + id) : [NONE],
        reveal: quatre.map((id) => ({ label: nom(ctx, id), value: ['', t('non pris en charge', 'unsupported'), t('jouable', 'playable'), t('vérifié', 'verified')][ctx.safe.get(id).deck] })),
      };
    },
  },

  histoire: {
    anneeCulture() { const [text, an] = pick(ANNEES); return nombre(text, an, { tol: TOL_ANNEE }); },
    choixCulture() { const [text, bon, faux] = pick(CHOIX); return quelMot(text, bon, shuffle(faux), []); },
    chiffreCulture() { const [text, n, unit, tol] = pick(CHIFFRES); return nombre(text, n, { tol, unit }); },
  },

  argent: {
    bibliothequeChere: (ctx) => quiLePlus(t('Qui a la bibliothèque la plus chère, au prix fort actuel ?', 'Who has the most expensive library, at current full prices?'), ctx.pub, (p) => valeur(ctx, p), euros),
    argentDort: (ctx) => quiLePlus(t('Qui a la plus grande valeur en jeux jamais lancés ?', 'Whose never-launched games are worth the most?'), ctx.pub, (p) => valeur(ctx, p, (g) => !g.minutes), euros),
    valeurBibliotheque(ctx) {
      const p = pick(ctx.pub.filter((x) => valeur(ctx, x) >= 10));
      return p && nombre(t('Combien vaut la bibliothèque de {nom}, au prix fort actuel ?', 'How much is {nom}\'s library worth in euros, at current full prices?', { nom: p.name }), valeur(ctx, p), { unit: '€', joueurs: [p] });
    },
    jeuPlusCher(ctx) {
      const p = pick(ctx.pub.filter((x) => x.prixFiables));
      const tri = p ? jeux(p).map((g) => g.appid).filter((id) => ctx.safe.get(id)?.prix).sort((a, b) => ctx.safe.get(b).prix - ctx.safe.get(a).prix) : [];
      if (tri.length < 4 || ctx.safe.get(tri[0]).prix === ctx.safe.get(tri[1]).prix) return null;
      return quelJeu(ctx, t('Quel est le jeu le plus cher de la bibliothèque de {nom} ?', 'What is the most expensive game in {nom}\'s library?', { nom: p.name }), tri[0], shuffle(tri.slice(1, 6)), { joueurs: [p.id], valeur: (id) => euros(ctx.safe.get(id).prix) });
    },
  },

  gouts: {
    goutsDouteux: (ctx) => quiLePlus(t('Qui a le plus d\'heures sur des jeux à moins de 75 % d\'avis positifs ?', 'Who has the most hours in games with less than 75% positive reviews?'), ctx.pub, (p) => enH(somme(jeux(p).filter((g) => ctx.safe.get(g.appid)?.note?.pct < 75), (g) => g.minutes)), enHeures),
    perleRare: (ctx) => quiLePlus(t('Qui a joué au jeu le moins connu (le moins d\'évaluations sur Steam) ?', 'Who has played the least known game (fewest reviews on Steam)?'), ctx.pub, (p) => Math.min(...jeux(p).filter((g) => g.minutes >= 60 && ctx.safe.get(g.appid)?.note).map((g) => ctx.safe.get(g.appid).note.nb)), (v) => quantite(v, 'evaluation'), true),
    mouton: (ctx) => (ctx.top.size < 50 ? null : quiLePlus(t('Qui possède le plus de jeux du top 100 Steam ?', 'Who owns the most games from Steam\'s top 100?'), ctx.pub, (p) => jeux(p).filter((g) => ctx.top.has(g.appid)).length, (v) => quantite(v, 'jeu'))),
    pireJeu(ctx) {
      const p = pick(ctx.pub.filter((x) => x.prixFiables));
      const tri = p ? jeux(p).map((g) => g.appid).filter((id) => ctx.safe.get(id)?.note).sort((a, b) => ctx.safe.get(a).note.pct - ctx.safe.get(b).note.pct) : [];
      if (tri.length < 4 || ctx.safe.get(tri[0]).note.pct === ctx.safe.get(tri[1]).note.pct) return null;
      return quelJeu(ctx, t('Quel est le jeu le moins bien noté de la bibliothèque de {nom} ?', 'What is the lowest rated game in {nom}\'s library?', { nom: p.name }), tri[0], shuffle(tri.slice(1, 6)), { joueurs: [p.id], valeur: (id) => pctPositif(ctx, id) });
    },
  },
};

// Ce que l'hôte peut bannir : des familles, faites de catégories. « bans » n'y est pas : il faut déjà l'accord de tous.
const THEMES = [
  { nom: t('Temps de jeu', 'Playtime'), liste: [['heures', t('Heures jouées', 'Hours played')], ['activite', t('Activité récente', 'Recent activity')], ['plateformes', t('Steam Deck, Linux et Mac', 'Steam Deck, Linux and Mac')]] },
  { nom: t('Bibliothèque', 'Library'), liste: [['bibliotheque', t('Jeux possédés', 'Games owned')], ['genres', t('Genres et studios', 'Genres and studios')], ['gouts', t('Goûts', 'Tastes')], ['argent', t('Valeur en euros', 'Value in euros')], ['wishlist', t('Wishlist', 'Wishlist')]] },
  { nom: t('Joueurs', 'Players'), liste: [['evaluations', t('Évaluations écrites', 'Reviews written')], ['profil', t('Profil Steam', 'Steam profile')], ['amis', t('Amis', 'Friends')], ['succes', t('Succès', 'Achievements')], ['kills', t('Kills', 'Kill counts')]] },
  { nom: t('Culture jeu vidéo', 'Video game knowledge'), liste: [['devine', t('Jeu à deviner', 'Guess the game')], ['culture', t('Sorties, studios et prix', 'Releases, studios and prices')], ['notes', t('Notes des jeux', 'Game ratings')], ['histoire', t('Histoire du jeu vidéo', 'Video game history')]] },
].map(({ nom: famille, liste }) => ({ nom: famille, themes: liste.map(([id, x]) => ({ id, nom: x })) }));
const IDS_THEMES = THEMES.flatMap((f) => f.themes.map((x) => x.id));

// ---------- Tirage des questions ----------
const empreinte = (q) => crypto.createHash('sha256').update(q.text.fr + (dans(q.citation?.texte, 'fr') || '')).digest('base64url').slice(0, 8);

// eviter : empreintes des questions déjà posées dans ce salon ; exclus : catégories bannies par l'hôte
function generateQuestions(ctx, n = NB_QUESTIONS, eviter = [], exclus = []) {
  const permises = Object.keys(CATEGORIES).filter((c) => !exclus.includes(c));
  const permisesGenerales = GENERALES.filter((c) => permises.includes(c));
  const interdits = new Set(eviter);
  const out = [];
  const fait = new Set();      // générateurs déjà utilisés
  const parCat = new Map();
  let nombres = 0;
  const part = (x) => Math.max(1, round(x * n / NB_QUESTIONS));
  // Moins il reste de catégories, plus chacune peut servir
  const maxParCategorie = Math.max(part(MAX_PAR_CATEGORIE), Math.ceil(2 * n / permises.length));
  const maxGenerales = Math.max(part(MAX_GENERALES), Math.ceil(n * permisesGenerales.length / permises.length));

  const essayer = (cat, gen, essais = 4) => {
    for (let k = 0; k < essais; k++) {
      let q = null;
      ctx.cites = new Set();
      try { q = CATEGORIES[cat][gen](ctx); } catch { q = null; }
      if (!q) continue;
      const cle = empreinte(q);
      if (interdits.has(cle)) continue;
      interdits.add(cle);
      fait.add(gen);
      parCat.set(cat, (parCat.get(cat) || 0) + 1);
      if (q.type === 'number') nombres++;
      out.push({ ...illustrer(ctx, q), gen, cat, cle });
      return true;
    }
    return false;
  };

  for (let k = 0; permises.includes('evaluations') && k < part(MIN_EVALUATIONS) && out.length < n; k++) essayer('evaluations', 'quiEvaluation', 12);
  // Puis des questions générales, qui marchent même avec des profils privés
  const generales = () => somme(GENERALES, (c) => parCat.get(c));
  for (let k = 0; permisesGenerales.length && k < 40 && generales() < part(MIN_GENERALES) && out.length < n; k++) {
    const cat = pick(permisesGenerales);
    const gen = pick(Object.keys(CATEGORIES[cat]).filter((g) => !fait.has(g)));
    if (gen && (parCat.get(cat) || 0) < 2) essayer(cat, gen);
  }
  // 1er passage : chaque type au plus une fois, catégories équilibrées, 40 % de champs libres au plus. 2e passage : on complète.
  for (const strict of [true, false]) {
    for (let tour = 0; tour < n && out.length < n; tour++) {
      let avance = false;
      for (const cat of shuffle(permises)) {
        if (out.length >= n) break;
        if (strict && (parCat.get(cat) || 0) >= maxParCategorie) continue;
        if (strict && GENERALES.includes(cat) && generales() >= maxGenerales) continue;
        for (const gen of shuffle(Object.keys(CATEGORIES[cat]))) {
          if (strict && fait.has(gen)) continue;
          const avant = out.length;
          if (!essayer(cat, gen)) continue;
          if (strict && out[avant].type === 'number' && nombres > n * 0.4) {
            const r = out.pop();
            nombres--;
            interdits.delete(r.cle);
            parCat.set(cat, parCat.get(cat) - 1);
            continue;
          }
          avance = true;
          break;
        }
      }
      if (!avance) break;
    }
  }
  return shuffle(out);
}

// Retire les joueurs partis. null = la question n'a plus de sens
function sansPartis(q, partis) {
  if (!partis.length) return q;
  const parti = new Set(partis);
  if (q.joueurs.some((id) => parti.has(id))) return null;
  if (q.type !== 'qcm') return q;
  const options = q.options.filter((o) => !parti.has(o.id));
  if (options.filter((o) => o.id !== NONE).length < 2) return null;
  const answers = q.answers.filter((id) => !parti.has(id));
  if (!answers.length && !q.multi) return null;
  return { ...q, options, answers: answers.length ? answers : [NONE], reveal: q.reveal.filter((r) => !parti.has(r.pid)) };
}

// Envoyé au navigateur PENDANT la question (jamais la réponse)
function toPublic(q) {
  const pub = { type: q.type, text: q.text, cat: q.cat };
  if (q.citation) pub.citation = q.citation;
  if (q.capture) pub.capture = true; // l'adresse contient le numéro du jeu : elle reste sur le serveur
  if (q.image) pub.image = q.image;
  if (q.type === 'qcm') {
    pub.multi = q.multi;
    pub.options = q.options.map((o) => ({ id: o.id, label: o.label, ...(o.pid ? { pid: o.pid } : {}), ...(o.image ? { image: o.image } : {}) }));
  } else {
    pub.unit = q.unit;
  }
  return pub;
}

// Envoyé APRÈS, à la révélation
const toReveal = (q) => ({
  answers: q.type === 'qcm' ? q.answers : null,
  answer: q.type === 'number' ? q.answer : null,
  stats: q.reveal,
});

const NOMBRE_RE = /^\d{1,12}([.,]\d{1,2})?$/;
const lireNombre = (rep) => {
  const t = typeof rep === 'string' ? rep.replace(/\s/g, '') : '';
  return NOMBRE_RE.test(t) ? Number(t.replace(',', '.')) : null;
};

// Réponse nettoyée ({ rep }) ou null si le format est faux
function lireReponse(q, rep) {
  if (q.type === 'number') return lireNombre(rep);
  const valides = new Set(q.options.map((o) => o.id));
  if (!q.multi) return typeof rep === 'string' && valides.has(rep) ? rep : null;
  if (!Array.isArray(rep) || !rep.length || rep.length > valides.size) return null;
  if (!rep.every((x) => typeof x === 'string' && valides.has(x))) return null;
  const choix = [...new Set(rep)];
  return choix.includes(NONE) && choix.length > 1 ? null : choix;
}

// Points : 0 à 1000. rep vient de lireReponse
function scoreAnswer(q, rep) {
  if (rep === null || rep === undefined) return 0;
  if (q.type === 'number') return Math.max(0, round(1000 * (1 - Math.abs(rep - q.answer) / q.tol)));
  if (!q.multi) return rep === q.answers[0] ? 1000 : 0;
  const bonnes = new Set(q.answers);
  const fausses = q.options.filter((o) => o.id !== NONE && !bonnes.has(o.id)).length;
  const bons = rep.filter((id) => bonnes.has(id)).length;
  // tout cocher ne rapporte rien : chaque erreur coûte 1 / nombre de mauvaises réponses possibles
  return Math.max(0, round(1000 * (bons / bonnes.size - (rep.length - bons) / Math.max(1, fausses))));
}

// Barème : une base garantie pour la bonne réponse, plus deux bonus.
// - vitesse : plein pendant la 1re seconde (le temps que la question s'affiche partout), puis baisse jusqu'à 10 %
// - ordre : à réponse égale, le suivant a toujours un écart net avec celui d'avant
const BAREME = { base: 500, vitesse: 250, ordre: [250, 150, 90, 50, 30, 20, 10, 0], plein: 1000, mini: 0.1 };
function bonusVitesse(temps, duree) {
  const part = Math.min(1, Math.max(0, (temps - BAREME.plein) / (duree - BAREME.plein)));
  return round(BAREME.vitesse * (1 - (1 - BAREME.mini) * part));
}

// reponses : [{ id, rep, temps }]. Rend une Map id -> { points, base, vitesse, ordre, place }
function noter(q, reponses, duree) {
  const l = reponses.map((r) => ({ ...r, justesse: scoreAnswer(q, r.rep) / 1000 })).filter((r) => r.justesse > 0).sort((a, b) => a.temps - b.temps);
  return new Map(l.map((r, i) => {
    // On ne passe derrière que ceux qui ont répondu avant ET au moins aussi bien : répondre n'importe quoi très vite ne vole pas la place
    const place = 1 + l.slice(0, i).filter((x) => x.temps < r.temps && x.justesse >= r.justesse).length;
    const base = round(BAREME.base * r.justesse);
    const vitesse = round(bonusVitesse(r.temps, duree) * r.justesse);
    const ordre = round((BAREME.ordre[place - 1] || 0) * r.justesse);
    return [r.id, { points: base + vitesse + ordre, base, vitesse, ordre, place }];
  }));
}

module.exports = { memeLicence, ressemblance, BAREME, bonusVitesse, noter, CATEGORIES, THEMES, IDS_THEMES, prepareGame, generateQuestions, sansPartis, toPublic, toReveal, lireReponse, scoreAnswer };
