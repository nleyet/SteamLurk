import { useEffect, useRef } from 'react';
import { langueActuelle, tr } from './langue.js';

// Les yeux qui lurkent : ils suivent le pointeur
export function Yeux({ className = '', cherche = false }) {
  const ref = useRef(null);
  useEffect(() => {
    if (cherche) return undefined;
    const suivre = (e) => {
      const svg = ref.current;
      if (!svg) return;
      const c = svg.getBoundingClientRect();
      const dx = e.clientX - (c.left + c.width / 2);
      const dy = e.clientY - (c.top + c.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const force = Math.min(1, d / 120);
      svg.style.setProperty('--px', `${(9 * force * dx) / d}px`);
      svg.style.setProperty('--py', `${(12 * force * dy) / d}px`);
    };
    window.addEventListener('pointermove', suivre, { passive: true });
    return () => window.removeEventListener('pointermove', suivre);
  }, [cherche]);
  return (
    <svg ref={ref} viewBox="0 0 100 60" aria-hidden="true" className={`${cherche ? 'cherche' : ''} ${className}`}>
      {[26, 74].map((x) => (
        <g key={x} className="oeil">
          <ellipse cx={x} cy="30" rx="22" ry="28" fill="#fff" stroke="#0e0f1c" strokeWidth="3" />
          <g className="pupille"><circle cx={x} cy="30" r="10" fill="#0e0f1c" /><circle cx={x + 3.5} cy="26" r="3" fill="#fff" /></g>
        </g>
      ))}
    </svg>
  );
}

export function Fenetre({ titre, droite, children, className = '' }) {
  return (
    <section className={`panneau rounded-md p-5 ${className}`}>
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{titre}</h2>
        {droite}
      </header>
      {children}
    </section>
  );
}

const TOUCHE = 'inline-flex min-h-12 items-center justify-center rounded-sm px-5 py-2.5 text-center font-bold transition-colors';
export const styleBouton = (principal, texte = 'text-lg') => `${TOUCHE} ${texte} ${principal ? 'btn-vert' : 'btn-bleu'} disabled:bg-creux disabled:bg-none disabled:text-doux`;

export const Bouton = ({ principal, texte, className = '', ...props }) => <button type="button" className={`${styleBouton(principal, texte)} ${className}`} {...props} />;

export function Avatar({ joueur, taille = 'size-11', className = '' }) {
  const cadre = `${taille} shrink-0 rounded-sm bg-creux ${className}`;
  return joueur?.avatar
    ? <img src={joueur.avatar} alt="" className={`${cadre} object-cover`} />
    : <span aria-hidden="true" className={`${cadre} grid place-items-center font-bold text-white`}>{joueur?.name?.[0]?.toUpperCase() || '?'}</span>;
}

export const Alerte = ({ children }) => (children ? <p role="alert" className="rounded-sm bg-rouge/70 px-4 py-3 font-medium text-white">{children}</p> : null);

export function ChoixLangue({ surChoix }) {
  return (
    <div role="group" aria-label={tr('Langue', 'Language')} className="flex shrink-0 overflow-hidden rounded-sm bg-creux">
      {[['fr', 'Français'], ['en', 'English']].map(([l, nom]) => (
        <button
          key={l} type="button" lang={l} aria-label={nom} title={nom} aria-pressed={langueActuelle() === l} onClick={() => surChoix(l)}
          className={`min-h-11 min-w-11 text-sm font-bold uppercase ${langueActuelle() === l ? 'bg-tuile text-white' : 'text-doux hover:text-white'}`}
        >{l}</button>
      ))}
    </div>
  );
}

// Fixe en bas à droite ; sur téléphone, en bas de page pour ne jamais couvrir une réponse
export const CodeSource = () => (
  <footer className="mt-auto flex justify-end p-4 sm:fixed sm:right-0 sm:bottom-0">
    <a href="https://github.com/nleyet/SteamLurk" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-sm bg-nuit px-4 text-sm font-bold text-doux shadow-lg transition-colors hover:text-white">
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-5 fill-current"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.100.16 1.920.08 2.120.51.56.82 1.270.82 2.150 0 3.070-1.870 3.750-3.650 3.950.29.25.54.73.54 1.480 0 1.070-.01 1.930-.01 2.200 0 .21.15.46.55.38A8.010 8.010 0 0 0 16 8c0-4.420-3.580-8-8-8z" /></svg>
      {tr('Code source', 'Source code')}
    </a>
  </footer>
);
