import { useState } from 'react';
import { api, message } from './api.js';
import { Alerte, Avatar, Bouton, Fenetre, Yeux, styleBouton } from './ui.jsx';
import { points, tr } from './langue.js';

export function Connexion({ invitation, erreur }) {
  return (
    <div className="grid items-center gap-8 md:grid-cols-[1.4fr_1fr] md:py-10">
      <div className="animate-monte">
        <h2 className="text-4xl leading-tight font-bold text-balance sm:text-6xl">{tr('Le quiz basé sur vos comptes\u00a0Steam', 'The quiz built from your Steam\u00a0accounts')}</h2>
        <p className="mt-4 max-w-lg text-lg text-doux">{tr('SteamLurk crée 15 questions à partir du temps de jeu, des wishlists et des évaluations de chaque joueur. De 2 à 8 joueurs.', 'SteamLurk creates 15 questions from each player\'s playtime, wishlist and reviews. For 2 to 8 players.')}</p>
        {invitation && <p className="mt-5 text-xl font-bold text-ciel">{tr('Invitation au salon', 'Invitation to room')} {invitation}</p>}
        <a href={`/auth/steam${invitation ? `?salon=${invitation}` : ''}`} className={`${styleBouton(true, 'text-xl')} mt-7 min-h-16 px-8`}>{tr('Se connecter avec Steam', 'Sign in with Steam')}</a>
        <div className="mt-5 max-w-lg"><Alerte>{message(erreur)}</Alerte></div>
        <p className="mt-6 max-w-lg text-sm text-doux">
          {tr('La connexion se fait sur le site de Steam : vérifiez que l\'adresse est bien', 'You sign in on Steam\'s own website: check that the address is')} <b>https://steamcommunity.com</b>. {tr('SteamLurk n\'a jamais accès à votre mot de passe et supprime les données de jeu à la fin de la partie.', 'SteamLurk never has access to your password and deletes game data when the game ends.')}
        </p>
      </div>
      <Yeux className="order-first mx-auto w-48 animate-pop sm:w-64 md:order-none md:w-full" />
    </div>
  );
}

export function ProfilPrive() {
  return (
    <div className="border-l-4 border-or rounded-sm bg-creux/80 p-4">
      <p className="font-bold text-or">{tr('Vos jeux sont privés', 'Your games are private')}</p>
      <p className="mt-1 text-sm">{tr('Vous pouvez jouer, mais très peu de questions porteront sur vous. Pour y remédier, ouvrez les', 'You can play, but very few questions will be about you. To change this, open your')} <a className="underline" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer">{tr('réglages de confidentialité Steam', 'Steam privacy settings')}</a> {tr('et passez « Détails des jeux » en public.', 'and set “Game details” to public.')}</p>
    </div>
  );
}

export function Menu({ moi, erreur, entrer, deconnecter }) {
  const [code, setCode] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [echec, setEchec] = useState(null);
  const agir = async (fn) => {
    setEnCours(true);
    setEchec(null);
    try { entrer(await fn()); } catch (e) { setEchec(e.code); setEnCours(false); }
  };
  return (
    <div className="mx-auto grid max-w-2xl animate-monte grid-cols-1 gap-6 md:py-6">
      <div className="flex items-center gap-4">
        <Avatar joueur={{ avatar: moi.avatar, name: moi.pseudo }} taille="size-20" className="text-3xl" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-3xl font-bold sm:text-4xl">{moi.pseudo}</h2>
          <p className="text-lg text-doux">{moi.profilPrive ? tr('Jeux privés', 'Private games') : `${points(Number(moi.nbJeux || 0))} ${tr('jeux', Number(moi.nbJeux) === 1 ? 'game' : 'games')}`}</p>
        </div>
        <button type="button" onClick={deconnecter} className="min-h-11 shrink-0 text-sm text-doux underline hover:text-white">{tr('Se déconnecter', 'Sign out')}</button>
      </div>
      {moi.profilPrive && <ProfilPrive />}
      <Alerte>{message(echec || erreur)}</Alerte>
      <Bouton principal texte="text-2xl" className="min-h-20" disabled={enCours} onClick={() => agir(() => api('/api/salon', {}))}>{enCours ? tr('Chargement…', 'Loading…') : tr('Créer un salon', 'Create a room')}</Bouton>
      <Fenetre titre={tr('Rejoindre un salon', 'Join a room')}>
        <form className="flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); agir(() => api('/api/salon/rejoindre', { code })); }}>
          <label className="sr-only" htmlFor="code">{tr('Code du salon', 'Room code')}</label>
          <input
            id="code" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCDEF"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            className="min-h-14 min-w-0 flex-1 basis-48 rounded-sm bg-creux px-4 text-3xl font-bold tracking-widest text-ciel placeholder:text-doux/60"
          />
          <Bouton type="submit" className="flex-1 sm:flex-none" disabled={enCours || code.length !== 6}>{tr('Rejoindre', 'Join')}</Bouton>
        </form>
      </Fenetre>
    </div>
  );
}
