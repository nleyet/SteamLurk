import { useEffect, useRef, useState } from 'react';
import { message } from './api.js';
import { Alerte, Avatar, Bouton } from './ui.jsx';
import { points, rang, secondes, tr } from './langue.js';

function useReste(fin) {
  const [reste, setReste] = useState(() => Math.max(0, fin - Date.now()));
  useEffect(() => {
    const maj = () => setReste(Math.max(0, fin - Date.now()));
    maj();
    const i = setInterval(maj, 100);
    return () => clearInterval(i);
  }, [fin]);
  return reste;
}

// Même calcul que le serveur (bonusVitesse), qui reste seul juge des points
const bonusVitesse = (temps, duree, { vitesse, plein, mini }) => Math.round(vitesse * (1 - (1 - mini) * Math.min(1, Math.max(0, (temps - plein) / (duree - plein)))));

function Chrono({ v, fin, joue }) {
  const reste = useReste(fin);
  const s = Math.ceil(reste / 1000);
  const enQuestion = v.etat === 'question';
  const gagne = v.revelation?.reponses.find((x) => x.pid === v.moi)?.points || 0;
  const repondu = v.monTemps !== undefined;
  const presse = enQuestion && !repondu && s <= 5;
  const bonus = v.bareme && bonusVitesse(v.duree - reste, v.duree, v.bareme) + (v.bareme.ordre[v.ontRepondu.length] || 0);
  const q = v.question;
  return (
    <div>
      <div className="flex min-h-9 items-end justify-between gap-3 sm:min-h-15">
        <p className="text-lg leading-none font-bold sm:text-2xl">Question {q.num}<span className="font-normal text-doux"> {tr('sur', 'of')} {q.total}</span></p>
        {!enQuestion && joue && <p className={`animate-pop text-right leading-none font-bold tabular-nums ${gagne ? 'text-vert' : 'text-corail'}`}><span className="text-3xl sm:text-5xl">+{points(gagne)}</span> <span className="text-lg">pts</span></p>}
        {enQuestion && repondu && <p className="text-right text-lg leading-none font-bold text-ciel tabular-nums">{tr('Répondu en', 'Answered in')} {secondes(v.monTemps)}</p>}
        {enQuestion && !repondu && joue && v.bareme && (
          <p className="text-right leading-none font-bold tabular-nums"><span className="text-2xl sm:text-4xl">{v.bareme.base}</span> <span className="text-3xl text-ciel sm:text-5xl">+{bonus}</span> <span className="text-lg text-doux">bonus</span></p>
        )}
      </div>
      <div className="mt-3 flex min-h-6 items-center gap-3">
        <div className="h-3 flex-1 overflow-hidden rounded-xs bg-creux"><div className={`h-full ${enQuestion ? (presse ? 'bg-corail' : 'bg-linear-to-r from-[#1a7fd0] to-ciel') : 'bg-doux/60'}`} style={{ width: `${Math.min(100, (100 * reste) / v.duree)}%` }} /></div>
        {enQuestion && <span className={`w-14 shrink-0 text-right text-2xl leading-none font-bold whitespace-nowrap tabular-nums ${presse ? 'text-corail' : 'text-white'}`}>{s} s</span>}
        {!enQuestion && <span className="shrink-0 leading-none text-doux tabular-nums">{tr('Suite dans', 'Next in')} {s} s</span>}
      </div>
    </div>
  );
}

const Pouce = ({ bas }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-7 fill-white ${bas ? 'rotate-180' : ''}`}><path d="M2 10h4v11H2zM8 10l4-8c1.700 0 3 1.300 3 3l-.7 4H20c1.300 0 2.200 1.200 1.900 2.400l-1.900 7.800A2.400 2.400 0 0 1 17.700 21H8z" /></svg>
);

function Citation({ c, reduite }) {
  if (c.source) return reduite ? null : (
    <figure className="panneau mt-5 max-w-3xl animate-pop overflow-hidden rounded-sm">
      <figcaption className="bg-black/30 px-4 py-2 text-doux sm:px-5">{c.source}</figcaption>
      <blockquote className="p-4 text-lg leading-snug break-words sm:p-5 sm:text-xl">{c.texte}</blockquote>
    </figure>
  );
  return (
    <figure className="panneau mt-5 max-w-3xl animate-pop overflow-hidden rounded-sm">
      <figcaption className="flex items-center gap-3 bg-black/30 text-lg text-white">
        <span className={`grid size-12 place-items-center ${c.pour ? 'bg-[#2b6fa3]' : 'bg-[#a34c25]'}`}><Pouce bas={!c.pour} /></span>
        {c.pour ? tr('Recommandé', 'Recommended') : tr('Non recommandé', 'Not recommended')}
      </figcaption>
      <blockquote className={`text-lg leading-snug break-words sm:text-xl ${reduite ? 'line-clamp-2 p-0 mx-4 my-3 sm:mx-5' : 'p-4 whitespace-pre-wrap sm:p-5'}`}>{c.texte}</blockquote>
    </figure>
  );
}

// Bannière du jeu ; si l'image manque, elle disparaît et le nom suffit
function Banniere({ src, className = '' }) {
  const [ko, setKo] = useState(false);
  return ko ? null : <img src={src} alt="" width="460" height="215" onError={() => setKo(true)} className={`aspect-[460/215] object-cover ${className}`} />;
}

// Image à deviner, relayée par le serveur
function Capture({ src, reduite }) {
  const [ko, setKo] = useState(false);
  return ko
    ? <p className="mt-5 text-lg text-doux">{tr('L\'image n\'a pas pu être chargée.', 'The image could not be loaded.')}</p>
    : <img src={src} alt={tr('Capture d\'écran du jeu à deviner', 'Screenshot of the game to guess')} width="600" height="338" onError={() => setKo(true)} className={`mt-5 aspect-[600/338] animate-pop rounded-sm bg-creux object-cover shadow-lg ${reduite ? 'w-52' : 'w-full max-w-[min(36rem,62vh)]'}`} />;
}

const inclut = (rep, id) => (Array.isArray(rep) ? rep.includes(id) : rep === id);

function Choix({ v, choisi, surClic, bloque }) {
  const q = v.question;
  const r = v.revelation;
  const parPid = new Map(v.joueurs.map((j) => [j.pid, j]));
  const visages = q.options.some((o) => o.pid);
  const jaquettes = q.options.some((o) => o.image);
  return (
    <div className={`grid gap-3 sm:gap-4 ${visages || jaquettes ? 'grid-cols-2 sm:grid-cols-4' : 'sm:grid-cols-2'}`}>
      {q.options.map((o, i) => {
        const pris = inclut(choisi, o.id);
        const bon = r?.answers.includes(o.id);
        const etat = r ? (bon ? 'bg-vertfonce text-white outline-2 outline-vert' : pris ? 'bg-rouge text-white' : 'bg-creux/80 text-doux') : pris ? 'tuile text-white outline-3 outline-ciel' : bloque ? 'tuile text-white opacity-60' : 'tuile text-white';
        const votes = r?.reponses.filter((x) => inclut(x.rep, o.id)) || [];
        return (
          <button
            key={o.id} type="button" disabled={bloque} aria-pressed={pris} onClick={() => surClic(o.id)}
            className={`flex min-h-16 min-w-0 animate-monte gap-2 overflow-hidden rounded-sm p-3 ${visages ? 'flex-col items-center justify-center text-center sm:p-4' : jaquettes ? 'flex-col items-start text-left' : 'flex-wrap items-center text-left sm:p-4'} ${etat}`}
            style={{ animationDelay: `${i * 50}ms` }}
          >
            {o.image && <Banniere src={o.image} className={`-mx-3 -mt-3 w-[calc(100%+1.5rem)] max-w-none ${r && !bon ? 'opacity-50' : ''}`} />}
            {o.pid && <Avatar joueur={parPid.get(o.pid) || { name: o.label }} taille="size-16 sm:size-24" className="text-3xl" />}
            <span className="max-w-full min-w-0 leading-tight font-bold break-words sm:text-lg">{o.label}</span>
            {r && (bon || pris) && <span className={`text-sm font-bold ${bon ? 'text-vert' : 'text-corail'}`}>{bon ? tr('Bonne réponse', 'Correct answer') : tr('Mauvaise réponse', 'Wrong answer')}</span>}
            {votes.length > 0 && <span className="flex flex-wrap gap-1" role="img" aria-label={`${tr('Choisi par', 'Chosen by')} ${votes.map((x) => parPid.get(x.pid)?.name).join(', ')}`}>{votes.map((x) => <Avatar key={x.pid} joueur={parPid.get(x.pid)} taille="size-7" className="text-sm" />)}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Revelation({ v }) {
  const r = v.revelation;
  const parPid = new Map(v.joueurs.map((j) => [j.pid, j]));
  const nombre = v.question.type === 'number';
  const moi = r.reponses.find((x) => x.pid === v.moi);
  const joue = parPid.get(v.moi)?.joue;
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <section className="animate-monte panneau rounded-sm p-5">
        <h3 className="mb-2 text-lg font-bold">{tr('Résultat', 'Result')}</h3>
        <ul className="grid gap-2">
          {r.stats.map((x, i) => (
            <li key={i} className="flex min-h-9 items-center gap-3">
              {x.pid && <Avatar joueur={parPid.get(x.pid)} taille="size-9" />}
              <span className="min-w-0 flex-1 truncate">{x.label}</span>
              <b className={nombre ? 'text-3xl font-bold text-ciel sm:text-4xl' : 'text-right text-lg'}>{x.value}</b>
            </li>
          ))}
        </ul>
      </section>
      <section className="animate-monte panneau rounded-sm p-5" style={{ animationDelay: '80ms' }}>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h3 className="text-lg font-bold">Points</h3>
          {joue && !moi && <span className="font-bold text-corail">{tr('Vous n\'avez pas répondu', 'You did not answer')}</span>}
        </div>
        {moi?.points > 0 && <p className="mb-3 text-doux tabular-nums">{tr('Réponse', 'Answer')} {moi.base}, {tr('vitesse', 'speed')} +{moi.vitesse}, {rang(moi.place)} +{moi.ordre}</p>}
        <ul className="grid gap-2">
          {v.joueurs.filter((j) => j.joue).sort((a, b) => b.score - a.score).map((j) => {
            const x = r.reponses.find((y) => y.pid === j.pid);
            return (
              <li key={j.pid} className="flex items-center gap-3">
                <Avatar joueur={j} taille="size-9" />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate font-bold">{j.name}{nombre && x && <span className="font-normal text-doux">{tr(' : ', ': ')}{points(x.rep)}</span>}</span>
                  <span className="block truncate text-sm text-doux tabular-nums">{!x ? tr('Pas de réponse', 'No answer') : x.temps === undefined ? '' : `${x.points ? `${rang(x.place)}, ` : ''}${secondes(x.temps)}`}</span>
                </span>
                <span className={`tabular-nums ${x?.points ? 'text-vert' : 'text-doux'}`}>+{points(x?.points || 0)}</span>
                <b className="w-16 text-right text-lg tabular-nums">{points(j.score)}</b>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export function Partie({ v, fin, agir, occupe, erreur }) {
  const q = v.question;
  const [brouillon, setBrouillon] = useState(q.multi ? [] : '');
  const champ = useRef(null);
  useEffect(() => { champ.current?.focus(); }, []);

  const enQuestion = v.etat === 'question';
  const joue = v.joueurs.find((j) => j.pid === v.moi)?.joue;
  const repondu = v.maReponse !== null;
  const bloque = !enQuestion || repondu || occupe || !joue;
  const envoyer = (rep) => agir('repondre', { num: q.num, rep });
  const cliquer = (id) => {
    if (!q.multi) { setBrouillon(id); envoyer(id); return; }
    setBrouillon((b) => (b.includes(id) ? b.filter((x) => x !== id) : id === 'none' ? ['none'] : [...b.filter((x) => x !== 'none'), id]));
  };
  const attendus = v.joueurs.filter((j) => j.joue);

  return (
    <div className="grid gap-6">
      <Chrono v={v} fin={fin} joue={joue} />
      {q.image && <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 scale-125 bg-cover bg-center opacity-25 blur-3xl" style={{ backgroundImage: `url("${q.image}")` }} />}
      <section>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
          {q.image && <Banniere src={q.image} className="w-44 shrink-0 animate-pop rounded-sm shadow-lg sm:w-72" />}
          <h2 className={`min-w-0 animate-monte leading-tight font-bold text-balance break-words ${q.text.length > 90 ? 'text-2xl sm:text-3xl' : 'text-2xl sm:text-4xl'}`}>{q.text}</h2>
        </div>
        {q.multi && enQuestion && <p className="mt-3 text-lg text-doux">{tr('Plusieurs réponses possibles.', 'More than one answer possible.')}</p>}
        {q.type === 'number' && enQuestion && !repondu && joue && <p className="mt-3 text-lg text-doux">{tr('Plus la réponse est proche, plus elle rapporte de points.', 'The closer the answer, the more points it earns.')}</p>}
        {q.citation && <Citation c={q.citation} reduite={!enQuestion} />}
        {q.capture && <Capture src={`/api/salon/${v.code}/capture/${q.num}`} reduite={!enQuestion} />}
        {(q.type === 'qcm' || enQuestion) && <div className="mt-6">
          {q.type === 'qcm' && <Choix v={v} choisi={v.maReponse ?? brouillon} surClic={cliquer} bloque={bloque} />}
          {q.type === 'number' && enQuestion && (
            <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); if (brouillon) envoyer(brouillon); }}>
              <label className="sr-only" htmlFor="nombre">{tr('Votre réponse', 'Your answer')}</label>
              <input
                id="nombre" ref={champ} inputMode="decimal" autoComplete="off" maxLength={14} disabled={bloque} value={repondu ? points(v.maReponse) : brouillon}
                onChange={(e) => setBrouillon(e.target.value.replace(tr(/[^\d.,]/g, /[^\d.]/g), ''))}
                className="min-h-20 w-56 max-w-full rounded-sm bg-creux px-5 text-5xl font-bold text-white tabular-nums inset-ring-1 inset-ring-ciel/50 disabled:text-ciel"
              />
              {q.unit && <span className="text-3xl font-bold">{q.unit}</span>}
              {!repondu && joue && <Bouton type="submit" principal texte="text-2xl" className="min-h-20 px-8" disabled={bloque || !/^\d+([.,]\d{1,2})?$/.test(brouillon)}>{tr('Valider', 'Submit')}</Bouton>}
            </form>
          )}
          {q.multi && enQuestion && !repondu && joue && <Bouton principal texte="text-xl" className="mt-5 min-h-16 w-full px-10 sm:w-auto" disabled={bloque || !brouillon.length} onClick={() => envoyer(brouillon)}>{tr('Valider', 'Submit')}</Bouton>}
        </div>}
      </section>
      <Alerte>{message(erreur)}</Alerte>
      {enQuestion ? (
        <div className="flex flex-wrap items-center gap-3 text-lg text-doux" role="status">
          <span>{!joue ? tr('Vous êtes spectateur. Vous pourrez jouer à la prochaine partie.', 'You are spectating. You can play in the next game.') : repondu ? tr('Réponse enregistrée. En attente des autres joueurs.', 'Answer saved. Waiting for the other players.') : tr('Ont répondu :', 'Answered:')}</span>
          <span className="flex gap-2">{attendus.map((j) => <span key={j.pid} title={j.name}><Avatar joueur={j} taille="size-10" className={v.ontRepondu.includes(j.pid) ? 'outline-2 outline-vert' : 'opacity-45'} /></span>)}</span>
        </div>
      ) : <Revelation v={v} />}
    </div>
  );
}
