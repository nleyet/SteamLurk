'use strict';
// langues.js : textes en français et en anglais.
// Dans un même salon, chacun joue dans sa langue : une question garde donc ses deux versions ({ fr, en }),
// et server.js ne garde que celle du joueur au moment d'envoyer la réponse (enLangue).

const LANGUES = ['fr', 'en'];
const LOCALES = { fr: 'fr-FR', en: 'en-US' };

const estTexte = (x) => typeof x?.fr === 'string' && typeof x?.en === 'string';
const dans = (x, langue) => (estTexte(x) ? x[langue] : x);
const deux = (fn) => ({ fr: fn('fr'), en: fn('en') });

// t('Qui possède {jeu} ?', 'Who owns {jeu}?', { jeu }) : les valeurs peuvent elles-mêmes être en deux langues
function t(fr, en, valeurs = {}) {
  const modeles = { fr, en };
  return deux((l) => modeles[l].replace(/\{(\w+)\}/g, (tout, k) => (k in valeurs ? String(dans(valeurs[k], l)) : tout)));
}

// Même texte affiché, dans une langue ou dans l'autre
const pareil = (a, b) => LANGUES.some((l) => dans(a, l) === dans(b, l));

// Remplace partout { fr, en } par le texte de la langue demandée
function enLangue(x, langue) {
  if (estTexte(x)) return x[langue];
  if (Array.isArray(x)) return x.map((y) => enLangue(y, langue));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, enLangue(y, langue)]));
  return x;
}

// ---------- Nombres, quantités et dates ----------
const chiffres = (v, langue) => Number(v).toLocaleString(LOCALES[langue]).replace(/\s/g, ' ');
const MOTS = { // singulier et pluriel
  jeu: { fr: ['jeu', 'jeux'], en: ['game', 'games'] },
  joueur: { fr: ['joueur', 'joueurs'], en: ['player', 'players'] },
  ami: { fr: ['ami', 'amis'], en: ['friend', 'friends'] },
  jour: { fr: ['jour', 'jours'], en: ['day', 'days'] },
  badge: { fr: ['badge', 'badges'], en: ['badge', 'badges'] },
  kill: { fr: ['kill', 'kills'], en: ['kill', 'kills'] },
  genre: { fr: ['genre', 'genres'], en: ['genre', 'genres'] },
  wishlist: { fr: ['wishlist', 'wishlists'], en: ['wishlist', 'wishlists'] },
  evaluation: { fr: ['évaluation', 'évaluations'], en: ['review', 'reviews'] },
  succes: { fr: ['succès', 'succès'], en: ['achievement', 'achievements'] },
  chatellerie: { fr: ['châtellerie', 'châtelleries'], en: ['hold', 'holds'] },
};
const pluriel = (v, langue) => (langue === 'fr' ? Math.abs(v) >= 2 : v !== 1); // « 0 jeu », mais « 0 games »

// quantite(3, 'jeu') : « 3 jeux » / « 3 games » ; quantite(9.99, '€') : « 9,99 € » / « €9.99 »
const quantite = (v, unite) => deux((l) => {
  const n = chiffres(v, l);
  if (MOTS[unite]) return `${n} ${MOTS[unite][l][Number(pluriel(v, l))]}`;
  if (l === 'en' && unite === '%') return `${n}%`;
  if (l === 'en' && (unite === '€' || unite === '$')) return unite + n;
  return `${n} ${unite}`;
});
// Unité affichée à côté du champ de réponse
const nomUnite = (unite) => (MOTS[unite] ? deux((l) => MOTS[unite][l][1]) : unite);

const moisAnnee = (ts) => deux((l) => new Date(ts * 1000).toLocaleDateString(LOCALES[l], { month: 'long', year: 'numeric', timeZone: 'UTC' }));
const jourMoisAnnee = (ts) => ({
  fr: new Date(ts * 1000).toLocaleDateString('fr-FR', { timeZone: 'UTC' }),
  en: new Date(ts * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), // « 3/4/2024 » se lit dans les deux sens
});

module.exports = { LANGUES, t, dans, deux, pareil, enLangue, quantite, nomUnite, moisAnnee, jourMoisAnnee };
