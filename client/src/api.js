import { langueActuelle, tr } from './langue.js';

const MESSAGES = {
  connexion: ['Votre session a expiré. Reconnectez-vous avec Steam.', 'Your session has expired. Sign in with Steam again.'],
  introuvable: ['Ce salon n\'existe pas ou n\'existe plus.', 'This room does not exist or no longer exists.'],
  en_cours: ['Une partie est en cours dans ce salon. Réessayez une fois qu\'elle est terminée.', 'A game is in progress in this room. Try again once it is over.'],
  plein: ['Ce salon est complet (8 joueurs).', 'This room is full (8 players).'],
  pas_assez: ['Il faut au moins 2 joueurs présents pour lancer.', 'At least 2 players must be present to start.'],
  pas_hote: ['Cette action est réservée à l\'hôte.', 'Only the host can do this.'],
  trop_vite: ['Trop de demandes à la suite. Patientez quelques secondes.', 'Too many requests in a row. Wait a few seconds.'],
  steam: ['Steam ne répond pas. Réessayez dans un instant.', 'Steam is not responding. Try again in a moment.'],
  stockage: ['Le site n\'est pas encore configuré : il manque la base Redis.', 'The site is not set up yet: the Redis database is missing.'],
  config: ['Le site n\'est pas encore configuré : il manque des variables d\'environnement.', 'The site is not set up yet: environment variables are missing.'],
  preparation: ['Les données Steam sont insuffisantes pour créer une partie. Vérifiez que vos profils sont publics, puis relancez.', 'There is not enough Steam data to create a game. Check that your profiles are public, then start again.'],
  themes: ['Pas assez de questions avec ces thèmes. Autorisez-en d\'autres ou vérifiez que vos profils sont publics, puis relancez.', 'Not enough questions with these topics. Allow more of them or check that your profiles are public, then start again.'],
  aucun_theme: ['Gardez au moins un thème.', 'Keep at least one topic.'],
  login: ['La connexion à Steam a échoué. Réessayez.', 'Steam sign-in failed. Try again.'],
  reseau: ['Connexion perdue. Nouvelle tentative en cours…', 'Connection lost. Trying again…'],
};
export const message = (code) => (code ? tr(...(MESSAGES[code] || ['Une erreur est survenue. Réessayez.', 'Something went wrong. Try again.'])) : '');

export async function api(chemin, corps, signal) {
  let r;
  try {
    r = await fetch(chemin, {
      signal,
      headers: { 'Accept-Language': langueActuelle(), ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) }, // le serveur envoie les questions dans cette langue
      ...(corps === undefined ? {} : { method: 'POST', body: JSON.stringify(corps) }),
    });
  } catch {
    throw Object.assign(new Error('reseau'), { code: 'reseau' });
  }
  const d = await r.json().catch(() => null);
  if (!r.ok) {
    const code = r.status === 429 ? 'trop_vite' : r.status === 401 ? 'connexion' : d?.erreur || 'serveur';
    throw Object.assign(new Error(code), { code });
  }
  return d;
}
