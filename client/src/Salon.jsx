import { useState } from 'react';
import { message } from './api.js';
import { ProfilPrive } from './Accueil.jsx';
import { Alerte, Avatar, Bouton, Fenetre, Yeux } from './ui.jsx';
import { points, tr } from './langue.js';

function Invitation({ code }) {
  const [copie, setCopie] = useState(false);
  const lien = `${location.origin}/?salon=${code}`;
  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { window.prompt(tr('Copiez ce lien :', 'Copy this link:'), lien); }
  };
  return (
    <Fenetre titre={tr('Inviter des joueurs', 'Invite players')}>
      <p className="mb-4 text-center text-5xl font-bold tracking-[0.12em] text-ciel select-all">{code}</p>
      <Bouton className="w-full" onClick={copier}>{copie ? tr('Lien copié', 'Link copied') : tr('Copier le lien', 'Copy link')}</Bouton>
    </Fenetre>
  );
}

function Joueurs({ v, agir }) {
  const hote = v.hote === v.moi;
  return (
    <section>
      <h2 className="mb-3 text-2xl font-bold">{v.joueurs.length} {v.joueurs.length > 1 ? tr('joueurs', 'players') : tr('joueur', 'player')} <span className="font-normal text-doux">{tr('sur', 'of')} {v.max}</span></h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {v.joueurs.map((j) => (
          <li key={j.pid} className={`panneau flex animate-pop items-center gap-3 rounded-sm border-l-4 p-3 ${j.present ? 'border-ligne' : 'border-doux/40 opacity-60'}`}>
            <Avatar joueur={j} taille="size-14" className="text-2xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold text-ligne">{j.name}{j.pid === v.moi && <span className="font-normal text-doux"> {tr('(vous)', '(you)')}</span>}</p>
              <p className="text-sm text-doux">{[j.pid === v.hote && tr('Hôte', 'Host'), !j.present && tr('Absent', 'Away'), j.prive && tr('Jeux privés', 'Private games')].filter(Boolean).join(', ') || tr('Prêt', 'Ready')}</p>
            </div>
            {hote && j.pid !== v.moi && <button type="button" className="min-h-11 px-2 text-sm text-doux underline hover:text-corail" onClick={() => agir('exclure', { pid: j.pid })}>{tr('Exclure', 'Remove')}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Un clic bannit ou autorise un thème ; le nom de la famille agit sur tous ses thèmes
function Themes({ v, agir, occupe }) {
  const { exclus, familles } = v.reglages;
  const total = familles.reduce((n, f) => n + f.themes.length, 0);
  const basculer = (ids) => {
    const tousBannis = ids.every((x) => exclus.includes(x));
    agir('regler', { exclus: tousBannis ? exclus.filter((x) => !ids.includes(x)) : [...new Set([...exclus, ...ids])] });
  };
  return (
    <details className="group mb-4 rounded-sm bg-creux">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 font-bold">
        {tr('Thèmes des questions', 'Question topics')}<span className="font-normal text-doux tabular-nums">{total - exclus.length}/{total}<svg viewBox="0 0 12 12" aria-hidden="true" className="ml-2 inline size-3 fill-none stroke-current stroke-2 transition-transform group-open:rotate-180"><path d="M2 4l4 4 4-4" /></svg></span>
      </summary>
      <div className="grid gap-4 p-3 pt-1">
        <p className="text-sm text-doux">{tr('Cliquez sur un thème pour le bannir.', 'Click a topic to ban it.')}</p>
        {familles.map((f) => {
          const ids = f.themes.map((x) => x.id);
          const bannis = ids.every((x) => exclus.includes(x));
          return (
            <div key={f.nom} role="group" aria-label={f.nom}>
              <div className="flex items-center justify-between gap-3">
                <p className="font-bold text-white">{f.nom}</p>
                <button type="button" disabled={occupe} onClick={() => basculer(ids)} aria-label={`${bannis ? tr('Autoriser tout', 'Allow all') : tr('Bannir tout', 'Ban all')} : ${f.nom}`} className="min-h-11 text-sm text-doux underline hover:text-white">
                  {bannis ? tr('Autoriser tout', 'Allow all') : tr('Bannir tout', 'Ban all')}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {f.themes.map((x) => {
                  const banni = exclus.includes(x.id);
                  return (
                    <button
                      key={x.id} type="button" aria-pressed={!banni} disabled={occupe} onClick={() => basculer([x.id])}
                      className={`min-h-11 rounded-sm px-3 text-left text-sm font-bold ${banni ? 'text-doux line-through inset-ring-1 inset-ring-doux/40 hover:text-white' : 'bg-tuile text-white hover:brightness-125'}`}
                    >{x.nom}</button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}

// L'hôte choisit, les autres voient le choix
function Reglages({ v, agir, occupe, hote }) {
  const { choix, familles, ...r } = v.reglages;
  const bannis = familles.flatMap((f) => f.themes).filter((x) => r.exclus.includes(x.id)).map((x) => x.nom);
  if (!hote) return <div className="mb-4"><p className="font-bold text-white">{tr(`${r.questions} questions de ${r.duree} secondes`, `${r.questions} questions, ${r.duree} seconds each`)}</p>{bannis.length > 0 && <p className="mt-1 text-sm text-doux">{tr('Thèmes bannis :', 'Banned topics:')} {bannis.join(' · ')}</p>}</div>;
  return [...[['questions', tr('Nombre de questions', 'Number of questions')], ['duree', tr('Secondes par question', 'Seconds per question')]].map(([cle, titre]) => (
    <div key={cle} role="group" aria-label={titre} className="mb-4">
      <p className="mb-2 text-sm text-doux">{titre}</p>
      <div className="flex overflow-hidden rounded-sm bg-creux">
        {choix[cle].map((x) => (
          <button
            key={x} type="button" aria-pressed={r[cle] === x} disabled={occupe} onClick={() => r[cle] !== x && agir('regler', { [cle]: x })}
            className={`min-h-11 flex-1 font-bold tabular-nums ${r[cle] === x ? 'bg-tuile text-white' : 'text-doux hover:text-white'}`}
          >{x}</button>
        ))}
      </div>
    </div>
  )), <Themes key="themes" v={v} agir={agir} occupe={occupe} />];
}

const PLACES = ['order-2 bg-linear-to-b from-[#a87b1c] to-panneau text-white', 'order-1 bg-linear-to-b from-tuile to-panneau text-white', 'order-3 bg-linear-to-b from-tuile to-panneau text-white'];

function Classement({ v }) {
  const tri = v.joueurs.filter((j) => j.joue).sort((a, b) => b.score - a.score);
  const max = tri[0]?.score || 1;
  const gagnants = tri.filter((j) => j.score === tri[0].score);
  const rang = (j) => tri.findIndex((x) => x.score === j.score) + 1;
  return (
    <section>
      <h2 className="mb-6 animate-monte text-3xl leading-tight font-bold text-balance sm:text-5xl">
        {!tri[0]?.score ? tr('Aucun point marqué', 'No points scored') : gagnants.length > 1 ? `${tr('Égalité :', 'Tie:')} ${gagnants.map((j) => j.name).join(tr(' et ', ' and '))}` : `${tri[0].name} ${tr('remporte la partie', 'wins the game')}`}
      </h2>
      <ol className="flex h-80 items-end gap-2 sm:gap-4">
        {tri.slice(0, 3).map((j, i) => (
          <li key={j.pid} className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end ${PLACES[i].split(' ')[0]}`}>
            <Avatar joueur={j} taille={i ? 'size-14' : 'size-20'} className={`animate-pop text-2xl ${i ? '' : 'shadow-[0_0_28px_4px] shadow-or/70 outline-2 outline-or'}`} />
            <p className="mt-2 max-w-full truncate text-lg font-bold">{j.name}</p>
            <div className={`mt-2 flex w-full origin-bottom animate-pousse flex-col items-center justify-start rounded-t-sm pt-3 ${PLACES[i].split(' ').slice(1).join(' ')}`} style={{ height: `${36 + (24 * j.score) / max}%` }}>
              <span className="text-4xl leading-none font-bold sm:text-5xl">{rang(j)}</span>
              <span className="mt-1 text-lg font-bold tabular-nums sm:text-2xl">{points(j.score)}</span>
            </div>
          </li>
        ))}
      </ol>
      {tri.length > 3 && (
        <ol start={4} className="mt-3 grid gap-2">
          {tri.slice(3).map((j) => (
            <li key={j.pid} className="flex items-center gap-3 panneau rounded-sm px-4 py-2">
              <span className="w-6 text-xl font-bold tabular-nums">{rang(j)}</span>
              <Avatar joueur={j} taille="size-9" />
              <span className="min-w-0 flex-1 truncate font-bold">{j.name}</span>
              <span className="text-lg font-bold tabular-nums">{points(j.score)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Attente({ v, agir, occupe, erreur }) {
  const hote = v.joueurs.find((j) => j.pid === v.hote);
  const jeSuisHote = v.hote === v.moi;
  const presents = v.joueurs.filter((j) => j.present).length;
  const fini = v.etat === 'fin';
  return (
    <div className="grid items-start gap-6 md:grid-cols-[1fr_21rem]">
      <div className="grid min-w-0 gap-8">
        {fini && <Classement v={v} />}
        <div className={fini ? 'hidden md:block' : ''}><Joueurs v={v} agir={agir} /></div>
        {v.joueurs.find((j) => j.pid === v.moi)?.prive && <ProfilPrive />}
      </div>
      <div className="grid gap-4">
        <Alerte>{message(erreur || v.erreur)}</Alerte>
        <Fenetre titre={fini ? tr('Nouvelle partie', 'New game') : tr('Partie', 'Game')}>
          <Reglages v={v} agir={agir} occupe={occupe} hote={jeSuisHote} />
          <label className="mb-4 flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ciel" checked={v.accords.moi} disabled={occupe} onChange={(e) => agir('accord', { bans: e.target.checked })} />
            <span>{tr('J\'accepte les questions sur les bans VAC.', 'I accept questions about VAC bans.')} <span className="text-doux">{tr('L\'accord de tous les joueurs est nécessaire', 'All players must agree')} ({v.accords.nombre}/{v.joueurs.length}).</span></span>
          </label>
          {jeSuisHote
            ? <Bouton principal texte="text-xl" className="min-h-16 w-full" disabled={occupe || presents < v.min} onClick={() => agir('lancer')}>{presents < v.min ? tr('2 joueurs minimum', '2 players minimum') : fini ? tr('Rejouer', 'Play again') : tr('Lancer la partie', 'Start the game')}</Bouton>
            : <p className="text-doux">{tr('En attente du lancement par', 'Waiting for the game to be started by')} {hote?.name || tr('l\'hôte', 'the host')}.</p>}
        </Fenetre>
        <Invitation code={v.code} />
        {fini && <div className="mt-4 md:hidden"><Joueurs v={v} agir={agir} /></div>}
      </div>
    </div>
  );
}

export function Chargement({ v }) {
  return (
    <div className="mx-auto grid max-w-2xl justify-items-center gap-6 py-8 text-center">
      <Yeux cherche className="w-56 sm:w-72" />
      <p className="text-3xl leading-tight font-bold text-balance text-white sm:text-5xl" role="status">{tr('Analyse de vos comptes Steam…', 'Analyzing your Steam accounts…')}</p>
      <div className="flex flex-wrap justify-center gap-2">{v.joueurs.filter((j) => j.joue).map((j) => <Avatar key={j.pid} joueur={j} taille="size-14" className="animate-pop text-xl" />)}</div>
      <p className="text-lg text-doux">{tr('Cette étape prend quelques secondes, selon la taille des bibliothèques. Pendant la partie, une réponse rapide rapporte plus de points.', 'This takes a few seconds, depending on the size of your libraries. During the game, faster answers earn more points.')}</p>
    </div>
  );
}
