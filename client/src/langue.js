// Langue de l'interface : celle choisie sur le site, sinon la première langue du navigateur que l'on connaît.
const LANGUES = ['fr', 'en'];
const CLE = 'sl_langue';
const connue = (l) => LANGUES.find((x) => String(l || '').toLowerCase().startsWith(x));
const memoire = () => { try { return localStorage.getItem(CLE); } catch { return null; } };

let langue = connue(memoire()) || (navigator.languages || []).map(connue).find(Boolean) || 'en';

function appliquer() {
  document.documentElement.lang = langue;
  document.querySelector('meta[name="description"]')?.setAttribute('content', tr(
    'Quiz multijoueur créé à partir de vos comptes Steam : temps de jeu, wishlists, succès et évaluations.',
    'Multiplayer quiz built from your Steam accounts: playtime, wishlists, achievements and reviews.',
  ));
}

export const langueActuelle = () => langue;
export function choisirLangue(l) {
  langue = l;
  try { localStorage.setItem(CLE, l); } catch { /* navigation privée : le choix dure le temps de la visite */ }
  appliquer();
}

// tr('Rejouer', 'Play again') : à appeler pendant l'affichage, pour suivre un changement de langue
export const tr = (fr, en) => (langue === 'fr' ? fr : en);

const locale = () => tr('fr-FR', 'en-US');
export const points = (n) => n.toLocaleString(locale());
export const secondes = (ms) => `${(ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const SUFFIXES = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
const ordinal = new Intl.PluralRules('en-US', { type: 'ordinal' });
export const rang = (n) => tr(n === 1 ? '1er' : `${n}e`, n + SUFFIXES[ordinal.select(n)]);

appliquer();
