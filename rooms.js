'use strict';
// rooms.js : salons multijoueur.
// - L'état vit dans le stockage partagé (Redis en ligne) : chaque serveur Vercel voit le même salon.
// - L'horloge ne vit pas ici : à chaque lecture, avancer() applique ce qu'elle impose (révélation, question suivante…).
// - En partie, etat() garde la requête ouverte tant que rien ne change pour le joueur. Un serveur relit le salon une fois
//   pour tous les joueurs qui attendent chez lui, au lieu d'une fois par joueur.
// - Les joueurs viennent UNIQUEMENT de la session. Le navigateur ne reçoit jamais de SteamID ni de réponse avant la révélation.

const crypto = require('crypto');
const Q = require('./questions');

// ---------- Réglages ----------
const LETTRES = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O (confusion avec 1 et 0)
const CODE_RE = /^[A-HJ-NP-Z]{6}$/;
const MIN_JOUEURS = 2;
const MAX_JOUEURS = 8;
const MIN_QUESTIONS = 3;
// Ce que l'hôte peut régler, et les valeurs de départ (duree : secondes par question)
const CHOIX = { questions: [5, 10, 15, 20, 25], duree: [10, 15, 20, 30] };
const REGLAGES = { questions: 15, duree: 15, exclus: [] }; // exclus : catégories de questions bannies
const DUREE_REVELATION = 6 * 1000;
const MARGE_RESEAU = 1000;
const DUREE_PREPARATION = 90 * 1000;
const DUREE_MAX_SALON = 2 * 60 * 60 * 1000;   // tout est effacé au bout de 2 h
const PRESENCE_ECRITURE = 8 * 1000;           // "je suis là" noté au plus toutes les 8 s au salon…
const PRESENCE_EN_JEU = 3 * 1000;             // … et 3 s en partie, où chaque joueur ne donne signe de vie que toutes les 6 s
const ATTENTE_MAX = 6 * 1000;                 // une requête sans nouveauté reçoit quand même une réponse
const RELECTURE = 1000;                       // un autre serveur a pu écrire : délai maximal pour le voir
const RELECTURE_PREPARATION = 500;            // tout le monde doit voir la 1re question en même temps
const ABSENT = 25 * 1000;                     // plus de nouvelles : on ne l'attend plus
const HOTE_ABSENT = 90 * 1000;                // le temps d'aller coller le code sur Discord
const PARTI = 3 * 60 * 1000;                  // retiré du salon (hors partie)
const DELAI_ENTRE_PARTIES = 20 * 1000;

class Refus extends Error {
  constructor(code) { super(code); this.code = code; }
}

const INVISIBLES = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const nettoyer = (x, max) => String(x ?? '').replace(INVISIBLES, '').normalize('NFC').trim().slice(0, max);
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

function avatarSur(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && u.hostname.endsWith('.steamstatic.com') ? u.href : '';
  } catch {
    return '';
  }
}

function nomUnique(membres, base) {
  const pris = new Set(membres.map((m) => m.name.toLowerCase()));
  if (!pris.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const n = `${base.slice(0, 27)} (${i})`;
    if (!pris.has(n.toLowerCase())) return n;
  }
}

const nouveauMembre = (steamid, profil, membres, t) => ({
  sid: steamid,
  pid: 'j' + crypto.randomBytes(6).toString('hex'),
  name: nomUnique(membres, nettoyer(profil.name, 32) || 'Joueur'),
  avatar: avatarSur(profil.avatar),
  prive: profil.private,
  bans: false,   // accord pour les questions sur les bans
  vu: t,
  joue: false,
  score: 0,
});

// ---------- Règles du jeu (fonctions pures : état + heure) ----------
const reglagesDe = (s) => ({ ...REGLAGES, ...s.reglages }); // un salon créé avant une mise à jour peut manquer d'un réglage
const dureeQuestion = (s) => reglagesDe(s).duree * 1000;
const membre = (s, sid) => s.membres.find((m) => m.sid === sid);
const present = (m, t) => t - m.vu < ABSENT;
const enAttente = (etat) => etat === 'question' || etat === 'revelation' || etat === 'chargement';
const horsPartie = (s) => s.etat === 'lobby' || s.etat === 'fin';
const pretes = (s, qs) => qs.slice(s.pos).map((q) => Q.sansPartis(q, s.partis)).filter(Boolean);

function questionSuivante(s, t, qs) {
  s.reponses = {};
  let q = null;
  while (!q && s.pos < (qs?.length || 0)) q = Q.sansPartis(qs[s.pos++], s.partis);
  if (!q || s.membres.filter((m) => m.joue).length < MIN_JOUEURS) return finir(s);
  s.q = q;
  s.num++;
  s.total = s.num + pretes(s, qs).length;
  s.etat = 'question';
  s.fin = t + dureeQuestion(s);
}

function reveler(s, t) {
  s.etat = 'revelation';
  s.fin = t + DUREE_REVELATION;
  const joueurs = s.membres.filter((m) => m.joue && s.reponses[m.sid]);
  const notes = Q.noter(s.q, joueurs.map((m) => ({ id: m.sid, ...s.reponses[m.sid] })), dureeQuestion(s));
  for (const m of joueurs) {
    const { rep, temps } = s.reponses[m.sid];
    s.reponses[m.sid] = { rep, temps, points: 0, ...notes.get(m.sid) };
    m.score += s.reponses[m.sid].points;
  }
}

function finir(s) {
  s.etat = 'fin';
  s.q = null;
  s.reponses = {};
  s.fin = 0;
}

function choisirHote(s, t) {
  const hote = membre(s, s.hote);
  if (hote && t - hote.vu < HOTE_ABSENT) return;
  const autre = s.membres.find((m) => present(m, t)) || (!hote && s.membres[0]);
  if (autre) s.hote = autre.sid;
}

function avancer(s, t, qs) {
  if (s.etat === 'chargement' && t > s.fin) { s.etat = 'lobby'; s.erreur = 'preparation'; }
  if (s.etat === 'question') {
    const attendus = s.membres.filter((m) => m.joue && present(m, t));
    if (t > s.fin + MARGE_RESEAU || (attendus.length && attendus.every((m) => s.reponses[m.sid]))) reveler(s, t);
  } else if (s.etat === 'revelation' && t >= s.fin) {
    questionSuivante(s, t, qs);
  }
  if (horsPartie(s)) s.membres = s.membres.filter((m) => t - m.vu < PARTI);
  choisirHote(s, t);
}

function retirer(s, sid, t, qs) {
  const m = membre(s, sid);
  if (!m) return;
  s.membres = s.membres.filter((x) => x !== m);
  delete s.reponses[sid];
  choisirHote(s, t);
  if (!m.joue || horsPartie(s) || s.etat === 'chargement') return;
  s.partis.push(m.pid);
  if (s.membres.filter((x) => x.joue).length < MIN_JOUEURS) return finir(s);
  const q = Q.sansPartis(s.q, s.partis);
  if (q) s.q = q; else questionSuivante(s, t, qs); // la question parlait de lui : on passe
}

// ---------- Ce que voit le navigateur ----------
// marque : empreinte de la vue, sans le temps restant. Le navigateur la renvoie pour n'être réveillé que s'il y a du nouveau
function vue(s, sid, t) {
  const v = contenu(s, sid, t);
  const { restant, ...reste } = v;
  v.marque = crypto.createHash('sha1').update(JSON.stringify(reste)).digest('base64url').slice(0, 16);
  return v;
}

function contenu(s, sid, t) {
  const moi = membre(s, sid);
  const v = {
    code: s.code,
    etat: s.etat,
    moi: moi.pid,
    hote: membre(s, s.hote)?.pid || null,
    joueurs: s.membres.map((m) => ({
      pid: m.pid, name: m.name, avatar: m.avatar, prive: m.prive, joue: m.joue, score: m.score, present: present(m, t),
    })),
    accords: { moi: moi.bans, nombre: s.membres.filter((m) => m.bans).length }, // combien, jamais qui
    reglages: { ...reglagesDe(s), ...(horsPartie(s) ? { choix: CHOIX, familles: Q.THEMES } : {}) },
    erreur: s.erreur || null,
    min: MIN_JOUEURS,
    max: MAX_JOUEURS,
  };
  if (s.etat !== 'question' && s.etat !== 'revelation') return v;
  v.question = { ...Q.toPublic(s.q), num: s.num, total: s.total };
  v.restant = Math.max(0, s.fin - t);
  v.duree = s.etat === 'question' ? dureeQuestion(s) : DUREE_REVELATION;
  v.maReponse = s.reponses[sid]?.rep ?? null;
  const ayantRepondu = s.membres.filter((m) => m.joue && s.reponses[m.sid]);
  if (s.etat === 'question') {
    v.ontRepondu = ayantRepondu.map((m) => m.pid);
    v.bareme = Q.BAREME;
    if (s.reponses[sid]) v.monTemps = s.reponses[sid].temps;
  } else {
    v.revelation = {
      ...Q.toReveal(s.q),
      reponses: ayantRepondu.map((m) => ({ pid: m.pid, ...s.reponses[m.sid] })),
    };
  }
  return v;
}

// ---------- Moteur : lecture, modification sûre, préparation ----------
function creerSalons({ stockage, steam, maintenant = Date.now }) {
  const partiesLues = new Map(); // id de partie -> questions (ne changent jamais) : évite de relire le stockage

  async function questionsDe(s) {
    if (s.etat !== 'question' && s.etat !== 'revelation') return null;
    const c = partiesLues.get(s.partie);
    if (c) return c;
    const qs = await stockage.lire('partie:' + s.partie);
    if (qs) garder(s.partie, qs);
    return qs;
  }
  function garder(id, qs) {
    if (partiesLues.size >= 50) partiesLues.delete(partiesLues.keys().next().value);
    partiesLues.set(id, qs);
  }

  // ----- Salons suivis par ce serveur : dernier état connu, présences à écrire, requêtes en attente -----
  const suivis = new Map(); // code -> { s, v, lu, vus, attentes, minuteur, releve }

  function suivre(code) {
    let l = suivis.get(code);
    if (!l) {
      const t = maintenant();
      for (const [c, x] of suivis) if (!x.attentes.size && !x.releve && t - x.lu > 60 * 1000) suivis.delete(c);
      l = { s: null, v: 0, lu: t, vus: new Map(), attentes: new Set(), minuteur: null, releve: false };
      suivis.set(code, l);
    }
    return l;
  }

  // « Je suis là » de tous les joueurs passés par ce serveur, en une écriture. Vrai s'il est temps de l'écrire
  function noterPresences(s, vus) {
    let ecrire = false;
    for (const m of s.membres) {
      const vu = vus.get(m.sid);
      if (!(vu > m.vu)) continue;
      if (vu - m.vu > (enAttente(s.etat) ? PRESENCE_EN_JEU : PRESENCE_ECRITURE)) ecrire = true;
      m.vu = vu;
    }
    return ecrire;
  }

  const apercu = (l, sid) => (l.s && membre(l.s, sid) ? vue(l.s, sid, maintenant()) : null);

  // Nouvel état lu ou écrit : on réveille ceux pour qui quelque chose a changé
  function memoriser(l, code, s, v, t) {
    if (v < l.v) return; // lecture partie avant une écriture plus récente
    Object.assign(l, { s, v, lu: t });
    for (const a of [...l.attentes]) {
      const x = apercu(l, a.sid);
      if (!x) a.finir(new Refus('introuvable'));
      else if (x.marque !== a.marque) a.finir(null, x);
    }
    programmer(l, code);
  }

  function programmer(l, code) {
    clearTimeout(l.minuteur);
    l.minuteur = null;
    if (!l.attentes.size || l.releve) return;
    const { s } = l;
    const echeance = s.etat === 'revelation' ? s.fin : s.etat === 'question' ? s.fin + MARGE_RESEAU + 1 : Infinity;
    const suite = Math.min(l.lu + (s.etat === 'chargement' ? RELECTURE_PREPARATION : RELECTURE), echeance);
    l.minuteur = setTimeout(relever, Math.max(0, suite - maintenant()), l, code);
  }

  async function relever(l, code) {
    l.releve = true;
    try {
      await modifier(code, () => {});
    } catch (e) {
      for (const a of [...l.attentes]) a.finir(e);
    }
    l.releve = false;
    programmer(l, code);
  }

  const attendre = (l, code, sid, marque, signal) => new Promise((ok, ko) => {
    const a = {
      sid,
      marque,
      finir(e, v) {
        l.attentes.delete(a);
        clearTimeout(limite);
        signal?.removeEventListener('abort', partir);
        if (e) ko(e); else ok(v);
      },
    };
    const partir = () => a.finir(null, null);
    const limite = setTimeout(() => a.finir(null, apercu(l, sid)), ATTENTE_MAX);
    if (signal?.aborted) { partir(); return; }
    signal?.addEventListener('abort', partir);
    l.attentes.add(a);
    if (!l.minuteur) programmer(l, code);
  });

  // Relit et recommence si quelqu'un a écrit entre-temps
  async function modifier(code, fn) {
    if (!CODE_RE.test(code)) throw new Refus('introuvable');
    const l = suivre(code);
    for (let essai = 0; essai < 25; essai++) {
      const lu = await stockage.lireSalon(code);
      const t = maintenant();
      if (!lu || t - lu.s.cree > DUREE_MAX_SALON) throw new Refus('introuvable');
      const { s } = lu;
      const presences = noterPresences(s, l.vus);
      const avant = JSON.stringify(s);
      const qs = await questionsDe(s);
      avancer(s, t, qs);
      const r = fn(s, t, qs);
      if (!presences && JSON.stringify(s) === avant) { memoriser(l, code, s, lu.v, t); return r; }
      const vide = s.membres.length === 0;
      const partie = s.partie;
      const terminee = partie && (vide || s.etat === 'fin');
      if (terminee) s.partie = null;
      if (await stockage.ecrireSalon(code, lu.v, vide ? null : s, DUREE_MAX_SALON - (t - s.cree))) {
        if (terminee) { partiesLues.delete(partie); await stockage.retirer('partie:' + partie).catch(() => {}); } // plus rien à garder
        memoriser(l, code, s, lu.v + 1, t);
        return r;
      }
      await pause(crypto.randomInt(10, 40 + essai * 15));
    }
    throw new Refus('serveur');
  }

  const exigerMembre = (s, sid) => { const m = membre(s, sid); if (!m) throw new Refus('introuvable'); return m; };
  const exigerHote = (s, sid) => { exigerMembre(s, sid); if (s.hote !== sid) throw new Refus('pas_hote'); };

  const profilDe = async (sid) => {
    try { return await steam.getProfil(sid); } catch { throw new Refus('steam'); }
  };

  // Un profil en erreur ne bloque pas les autres : il joue, mais aucune question ne porte sur ses données
  const donneesDe = (sid) => steam.getPlayerData(sid).catch(() => ({
    steamid: sid, created: null, enCours: null, level: null, badges: null, xp: null, games: null, friends: null, recents: null, wishlist: null, badgeFavori: null, reviews: [],
  }));

  async function creer(sid) {
    const profil = await profilDe(sid);
    for (let essai = 0; essai < 10; essai++) {
      const t = maintenant();
      const code = Array.from({ length: 6 }, () => LETTRES[crypto.randomInt(LETTRES.length)]).join('');
      const s = {
        code, cree: t, hote: sid, membres: [nouveauMembre(sid, profil, [], t)], bannis: [], reglages: { ...REGLAGES },
        etat: 'lobby', partie: null, pos: 0, num: 0, total: 0, q: null, reponses: {}, partis: [], vues: [], fin: 0, lance: 0, erreur: null,
      };
      if (await stockage.ecrireSalon(code, 0, s, DUREE_MAX_SALON)) return vue(s, sid, t);
    }
    throw new Refus('serveur');
  }

  async function rejoindre(sid, code) {
    const verifierPlace = (s) => {
      if (s.bannis.includes(sid)) throw new Refus('introuvable'); // un exclu ne sait pas si le salon existe
      if (membre(s, sid)) return true;
      if (!horsPartie(s)) throw new Refus('en_cours');
      if (s.membres.length >= MAX_JOUEURS) throw new Refus('plein');
      return false;
    };
    const deja = await modifier(code, (s, t) => { if (!verifierPlace(s)) return null; membre(s, sid).vu = t; return vue(s, sid, t); });
    if (deja) return deja;
    const profil = await profilDe(sid);
    return modifier(code, (s, t) => {
      if (!verifierPlace(s)) s.membres.push(nouveauMembre(sid, profil, s.membres, t));
      return vue(s, sid, t);
    });
  }

  // marque : la vue que le navigateur affiche déjà. S'il n'y a rien de neuf en partie, on attend qu'il y en ait
  async function etat(sid, code, marque, signal) {
    if (!CODE_RE.test(code)) throw new Refus('introuvable');
    const l = suivre(code);
    l.vus.set(sid, maintenant());
    const recent = marque && l.s && maintenant() - l.lu < RELECTURE; // déjà relu il y a moins d'1 s pour quelqu'un d'autre
    let v = recent ? apercu(l, sid) : null;
    if (!v || v.marque !== marque) v = await modifier(code, (s, t) => { exigerMembre(s, sid); return vue(s, sid, t); });
    if (!marque || v.marque !== marque || !enAttente(v.etat)) return v;
    v = apercu(l, sid);
    if (v && v.marque !== marque) return v;
    return attendre(l, code, sid, marque, signal);
  }

  const quitter = (sid, code) => modifier(code, (s, t, qs) => { retirer(s, sid, t, qs); });

  const exclure = (sid, code, pid) => modifier(code, (s, t, qs) => {
    exigerHote(s, sid);
    const cible = s.membres.find((m) => m.pid === pid);
    if (!cible || cible.sid === sid) throw new Refus('introuvable');
    s.bannis.push(cible.sid);
    retirer(s, cible.sid, t, qs);
    return vue(s, sid, t);
  });

  const accorder = (sid, code, bans) => modifier(code, (s, t) => {
    const m = exigerMembre(s, sid);
    if (!horsPartie(s)) throw new Refus('en_cours');
    m.bans = bans === true;
    return vue(s, sid, t);
  });

  const regler = (sid, code, demande) => modifier(code, (s, t) => {
    exigerHote(s, sid);
    if (!horsPartie(s)) throw new Refus('en_cours');
    const nouveaux = { ...reglagesDe(s) };
    for (const [cle, permis] of Object.entries(CHOIX)) {
      if (demande[cle] === undefined) continue;
      if (!permis.includes(demande[cle])) throw new Refus('format');
      nouveaux[cle] = demande[cle];
    }
    if (demande.exclus !== undefined) {
      if (!Array.isArray(demande.exclus) || !demande.exclus.every((x) => Q.IDS_THEMES.includes(x))) throw new Refus('format');
      nouveaux.exclus = Q.IDS_THEMES.filter((x) => demande.exclus.includes(x));
      if (nouveaux.exclus.length === Q.IDS_THEMES.length) throw new Refus('aucun_theme');
    }
    s.reglages = nouveaux;
    return vue(s, sid, t);
  });

  const repondre = (sid, code, num, brute) => modifier(code, (s, t) => {
    const m = exigerMembre(s, sid);
    if (s.etat !== 'question' || num !== s.num) throw new Refus('trop_tard');
    if (!m.joue) throw new Refus('pas_en_jeu');
    if (s.reponses[sid]) throw new Refus('deja');
    const rep = Q.lireReponse(s.q, brute);
    if (rep === null) throw new Refus('format');
    const duree = dureeQuestion(s);
    const temps = Math.min(duree, Math.max(0, duree - (s.fin - t)));
    s.reponses[sid] = { rep, temps }; // points calculés à la révélation, quand on connaît l'ordre
    m.vu = t;
    avancer(s, t, null); // tout le monde a répondu : révélation immédiate
    return vue(s, sid, t);
  });

  // Adresse de l'image à deviner : réservée au serveur, qui la relaie sans dire de quel jeu il s'agit
  async function capture(sid, code, num) {
    const lu = CODE_RE.test(code) ? await stockage.lireSalon(code) : null;
    if (!lu || !membre(lu.s, sid) || lu.s.num !== num || !lu.s.q?.capture) throw new Refus('introuvable');
    return lu.s.q.capture;
  }

  async function lancer(sid, code) {
    const partie = crypto.randomBytes(9).toString('base64url');
    const { joueurs, bans, vues, nombre, exclus } = await modifier(code, (s, t) => {
      exigerHote(s, sid);
      if (!horsPartie(s)) throw new Refus('en_cours');
      if (t - s.lance < DELAI_ENTRE_PARTIES) throw new Refus('trop_vite');
      const la = s.membres.filter((m) => present(m, t));
      if (la.length < MIN_JOUEURS) throw new Refus('pas_assez');
      s.membres.forEach((m) => { m.joue = la.includes(m); m.score = 0; });
      Object.assign(s, { etat: 'chargement', partie, pos: 0, num: 0, total: 0, q: null, reponses: {}, partis: [], erreur: null, lance: t, fin: t + DUREE_PREPARATION });
      return { joueurs: la.map(({ sid: id, pid, name }) => ({ sid: id, pid, name })), bans: la.every((m) => m.bans), vues: s.vues, nombre: reglagesDe(s).questions, exclus: reglagesDe(s).exclus };
    });

    let questions = null;
    try {
      const donnees = await Promise.all(joueurs.map(async (j) => ({ ...(await donneesDe(j.sid)), pid: j.pid, name: j.name })));
      const ctx = await Q.prepareGame(donnees, steam, { bans });
      questions = Q.generateQuestions(ctx, nombre, vues, exclus); // les données brutes ne sont pas gardées
      if (questions.length >= MIN_QUESTIONS) {
        await stockage.mettre('partie:' + partie, questions, DUREE_MAX_SALON);
        garder(partie, questions);
      } else questions = null;
    } catch (e) {
      console.error('[salons] préparation impossible :', e.message);
      questions = null;
    }

    return modifier(code, (s, t) => {
      const resultat = () => (membre(s, sid) ? vue(s, sid, t) : null); // l'hôte a pu partir entre-temps
      if (s.etat !== 'chargement' || s.partie !== partie) return resultat();
      if (!questions) {
        s.etat = 'lobby';
        s.erreur = exclus.length ? 'themes' : 'preparation';
        s.lance = 0;
        return resultat();
      }
      const restants = new Set(s.membres.map((m) => m.pid));
      s.partis = joueurs.map((j) => j.pid).filter((pid) => !restants.has(pid));
      s.vues = [...s.vues, ...questions.map((q) => q.cle)].slice(-150);
      questionSuivante(s, t, questions);
      return resultat();
    });
  }

  return { creer, rejoindre, etat, quitter, exclure, accorder, regler, repondre, lancer, capture };
}

module.exports = { creerSalons, Refus };
