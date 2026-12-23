import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { Connexion, Menu } from './Accueil.jsx';
import { Attente, Chargement } from './Salon.jsx';
import { Partie } from './Partie.jsx';
import { ChoixLangue, CodeSource, Yeux } from './ui.jsx';
import { choisirLangue, langueActuelle, tr } from './langue.js';
import './style.css';

const params = new URLSearchParams(location.search);
const codeUrl = /^[A-HJ-NP-Z]{6}$/.test(params.get('salon') || '') ? params.get('salon') : null;
const erreurUrl = params.get('erreur') === 'login' ? 'login' : null;
const allerA = (code) => history.replaceState(null, '', code ? `/?salon=${code}` : '/');
if (erreurUrl) allerA(codeUrl);

function App() {
  const [moi, setMoi] = useState(undefined); // undefined : on ne sait pas encore ; null : pas connecté
  const [salon, setSalon] = useState(null);  // { v, fin }
  const [erreur, setErreur] = useState(erreurUrl);
  const [occupe, setOccupe] = useState(false);
  const [langue, setLangue] = useState(langueActuelle); // la changer réaffiche toute la page
  const code = useRef(null);
  const ordre = useRef(0);                   // ignore les réponses arrivées dans le désordre
  const recu = useRef(0);
  const langueLue = useRef(langue);

  const recevoir = useCallback((v, n) => {
    if (n < recu.current || !v?.etat) return false;
    recu.current = n;
    code.current = v.code;
    allerA(v.code);
    setSalon((avant) => {
      const fin = Date.now() + (v.restant || 0);
      const meme = avant && avant.v.etat === v.etat && avant.v.question?.num === v.question?.num;
      return { v, fin: meme ? Math.min(avant.fin, fin) : fin }; // le chrono ne recule jamais
    });
    return true;
  }, []);
  const sortir = useCallback((err = null) => {
    recu.current = ++ordre.current;
    code.current = null;
    allerA(null);
    setSalon(null);
    setErreur(err);
  }, []);
  const entrer = useCallback((v) => { setErreur(null); recevoir(v, ++ordre.current); }, [recevoir]);

  useEffect(() => {
    (async () => {
      let m;
      try { m = await api('/api/me'); } catch (e) {
        if (e.code !== 'connexion') setErreur(e.code);
        setMoi(null);
        return;
      }
      if (codeUrl) {
        try { entrer(await api('/api/salon/rejoindre', { code: codeUrl })); } catch (e) { setErreur(e.code); allerA(null); }
      }
      setMoi(m);
    })();
  }, [entrer]);

  // Mise à jour continue. Au salon : toutes les 2 s. En partie : le serveur garde la requête ouverte et répond dès que
  // quelque chose change ; on lui dit ce qu'on affiche déjà (marque) et on redemande aussitôt.
  const etat = salon?.v.etat;
  const fin = salon?.fin;
  const actif = !!salon;
  const jeu = etat === 'question' || etat === 'revelation';
  const marque = jeu || etat === 'chargement' ? salon.v.marque : undefined;
  const finLue = useRef(fin);
  finLue.current = fin;
  const lue = useRef(null); // dernière lecture sans nouveauté : { marque, duree }
  useEffect(() => {
    if (!actif) return undefined;
    let arret = false;
    let minuteur;
    let echecs = 0;
    let requete;
    const delai = () => {
      // Un serveur qui répond « rien de neuf » sans avoir attendu : on ne le relance pas en boucle
      if (marque && !echecs && !(lue.current?.marque === marque && lue.current.duree < 1000)) return 0;
      const versFin = finLue.current - Date.now() + (etat === 'question' ? 1050 : 50); // 1 s de marge réseau côté serveur
      return jeu && versFin > 0 ? Math.max(150, Math.min(1000, versFin)) : jeu ? 1000 : etat === 'chargement' ? 500 : 2000; // préparation : tout le monde doit voir la 1re question en même temps
    };
    const lire = async (attendre = true) => {
      clearTimeout(minuteur);
      requete?.abort();
      const c = requete = new AbortController();
      const garde = setTimeout(() => c.abort(), 15000); // connexion morte sans que le navigateur le dise
      const n = ++ordre.current;
      const debut = Date.now();
      let nouveau = false;
      try {
        const v = await api(`/api/salon/${code.current}${marque && attendre ? `?vu=${marque}` : ''}`, undefined, c.signal);
        if (arret || requete !== c) return;
        lue.current = attendre ? { marque: v.marque === marque ? marque : null, duree: Date.now() - debut } : null;
        if (echecs) setErreur(null);
        echecs = 0;
        nouveau = recevoir(v, n) && v.marque !== marque;
      } catch (e) {
        if (arret || requete !== c) return;
        if (e.code === 'connexion') { sortir('connexion'); setMoi(null); return; }
        if (e.code === 'introuvable') {
          // Revenu après une longue absence : on tente de reprendre sa place
          try { recevoir(await api('/api/salon/rejoindre', { code: code.current }), ++ordre.current); } catch (x) { if (!arret && x.code !== 'reseau') sortir(x.code); }
        } else if (++echecs >= 2) setErreur('reseau');
      } finally {
        clearTimeout(garde);
      }
      if (arret || requete !== c) return;
      // Du nouveau : l'effet repart de lui-même avec la nouvelle marque, ceci n'est qu'un filet
      minuteur = setTimeout(() => lire(!echecs), nouveau && marque ? 1000 : delai()); // après une coupure : réponse immédiate, pour retirer le message d'erreur
    };
    const reveil = () => { if (!document.hidden) lire(false); };
    const coupure = () => lire(false); // réseau perdu : la requête en attente ne répondra plus
    // Langue changée en cours de salon : la question est relue tout de suite dans la nouvelle
    const changee = langueLue.current !== langue;
    langueLue.current = langue;
    minuteur = setTimeout(() => lire(!changee), changee ? 0 : delai());
    document.addEventListener('visibilitychange', reveil);
    window.addEventListener('offline', coupure);
    return () => { arret = true; clearTimeout(minuteur); requete?.abort(); document.removeEventListener('visibilitychange', reveil); window.removeEventListener('offline', coupure); };
  }, [actif, etat, langue, marque, recevoir, sortir]);

  const agir = async (action, corps = {}) => {
    setOccupe(true);
    setErreur(null);
    const n = ++ordre.current;
    try {
      const v = await api(`/api/salon/${action}`, { code: code.current, ...corps });
      if (code.current) recevoir(v, Math.max(n, recu.current));
    } catch (e) {
      if (e.code !== 'trop_tard' && e.code !== 'deja') setErreur(e.code);
    }
    setOccupe(false);
  };
  const quitter = async () => {
    const c = code.current;
    sortir();
    try { await api('/api/salon/quitter', { code: c }); } catch { /* le salon nous oubliera tout seul */ }
  };
  const deconnecter = async () => {
    try { await api('/api/deconnexion', {}); setMoi(null); setErreur(null); } catch (e) { setErreur(e.code); }
  };

  const v = salon?.v;
  return (
    <>
      <header className="bg-nuit shadow-lg"><div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Yeux className="w-12" />SteamLurk</h1>
        <div className="flex items-center gap-3 sm:gap-5">
          {v && <button type="button" onClick={quitter} className="min-h-11 text-doux underline hover:text-white">{tr('Quitter', 'Leave')}<span className="max-sm:sr-only"> {tr('le salon', 'room')}</span></button>}
          <ChoixLangue surChoix={(l) => { choisirLangue(l); setLangue(l); }} />
        </div>
      </div></header>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:pt-8 sm:pb-24">
        {moi === undefined && <p className="text-xl" role="status">{tr('Chargement…', 'Loading…')}</p>}
        {moi === null && <Connexion invitation={codeUrl} erreur={erreur} />}
        {moi && !v && <Menu moi={moi} erreur={erreur} entrer={entrer} deconnecter={deconnecter} />}
        {moi && v && (etat === 'lobby' || etat === 'fin') && <Attente v={v} agir={agir} occupe={occupe} erreur={erreur} />}
        {moi && etat === 'chargement' && <Chargement v={v} />}
        {moi && (etat === 'question' || etat === 'revelation') && <Partie key={v.question.num} v={v} fin={fin} agir={agir} occupe={occupe} erreur={erreur} />}
      </main>
      <CodeSource />
    </>
  );
}

createRoot(document.getElementById('app')).render(<App />);
