'use strict';
// steam.js : appels à l'API Steam, au Store et aux pages publiques d'évaluations.
// Aucun log contenant un SteamID ou la clé. Toute donnée privée ou en erreur vaut null : la question est ignorée.

const API = 'https://api.steampowered.com';
const STEAMID_RE = /^7656119\d{10}$/;

async function demander(url, format, delai = 8000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(delai) });
  if (!res.ok) throw new Error('HTTP ' + res.status); // jamais l'URL (elle contient la clé)
  return res[format]();
}
const getJson = (url) => demander(url, 'json');
const cle = () => encodeURIComponent(process.env.STEAM_API_KEY || '');
const optionnel = (p) => Promise.resolve(p).catch(() => null);
const nb = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const tableau = (x) => (Array.isArray(x) ? x : null);

function verifierId(steamid) {
  if (typeof steamid !== 'string' || !STEAMID_RE.test(steamid)) throw new Error('SteamID invalide');
}

const lireResume = async (steamid) => {
  const r = await getJson(`${API}/ISteamUser/GetPlayerSummaries/v2/?key=${cle()}&steamids=${steamid}`);
  const p = r?.response?.players?.[0];
  if (!p) throw new Error('profil introuvable');
  return p;
};

const lireJeux = async (steamid) => {
  const r = await optionnel(getJson(`${API}/IPlayerService/GetOwnedGames/v1/?key=${cle()}&steamid=${steamid}&include_appinfo=1&include_played_free_games=1`));
  return tableau(r?.response?.games)?.filter((g) => Number.isInteger(g?.appid)).map((g) => ({
    appid: g.appid,
    name: String(g.name || '').slice(0, 100),
    minutes: nb(g.playtime_forever),
    minutes2w: nb(g.playtime_2weeks),
    lastPlayed: nb(g.rtime_last_played),
    linux: nb(g.playtime_linux_forever),
    mac: nb(g.playtime_mac_forever),
    deck: nb(g.playtime_deck_forever),
  })) || null;
};

// Pour l'accueil et l'entrée dans un salon : le minimum
async function getProfil(steamid) {
  verifierId(steamid);
  const [p, jeux] = await Promise.all([lireResume(steamid), lireJeux(steamid)]);
  return {
    name: String(p.personaname || '').slice(0, 64),
    avatar: typeof p.avatarfull === 'string' ? p.avatarfull : '',
    nbJeux: jeux?.length || 0,
    private: !jeux?.length,
  };
}

// Pour une partie : tout ce qui sert aux questions
async function getPlayerData(steamid) {
  verifierId(steamid);
  const q = `key=${cle()}&steamid=${steamid}`;
  const [p, games, amis, niveau, badges, recents, souhaits, favori, reviews] = await Promise.all([
    lireResume(steamid),
    lireJeux(steamid),
    optionnel(getJson(`${API}/ISteamUser/GetFriendList/v1/?${q}&relationship=friend`)),
    optionnel(getJson(`${API}/IPlayerService/GetSteamLevel/v1/?${q}`)),
    optionnel(getJson(`${API}/IPlayerService/GetBadges/v1/?${q}`)),
    optionnel(getJson(`${API}/IPlayerService/GetRecentlyPlayedGames/v1/?${q}`)),
    optionnel(getJson(`${API}/IWishlistService/GetWishlist/v1/?${q}`)),
    optionnel(getJson(`${API}/IPlayerService/GetFavoriteBadge/v1/?${q}`)),
    optionnel(getReviews(steamid)),
  ]);
  const niv = niveau?.response?.player_level;
  const xp = badges?.response?.player_xp;
  return {
    steamid,
    name: String(p.personaname || '').slice(0, 64),
    created: nb(p.timecreated) || null,
    enCours: Number(p.gameid) || null,
    level: Number.isFinite(niv) ? niv : null,
    badges: tableau(badges?.response?.badges)?.length ?? null,
    xp: Number.isFinite(xp) ? xp : null,
    games,
    friends: tableau(amis?.friendslist?.friends)
      ?.filter((f) => STEAMID_RE.test(f?.steamid))
      .map((f) => ({ steamid: f.steamid, depuis: nb(f.friend_since) })) || null,
    recents: games && tableau(recents?.response?.games)?.map((g) => ({ appid: Number(g.appid), minutes2w: nb(g.playtime_2weeks) })) || null,
    // liste vide = privée ou vide, impossible à distinguer : traitée comme inconnue
    wishlist: tableau(souhaits?.response?.items)?.map((w) => ({ appid: Number(w.appid), ajout: nb(w.date_added), rang: nb(w.priority) })) || null,
    badgeFavori: Number(favori?.response?.appid) || null, // jeu du badge ; rien pour un badge Steam (ancienneté, soldes…)
    reviews: reviews || [],
    private: !games?.length,
  };
}

// ---------- Évaluations (page publique, pas d'API officielle) ----------
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decoder = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, e) => {
  if (e[0] !== '#') return ENTITES[e.toLowerCase()] ?? tout;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

function lireReviews(html) {
  return String(html).split('class="review_box"').slice(1).map((bloc) => {
    const appid = Number(bloc.match(/\/recommended\/(\d+)/)?.[1]);
    const pouce = bloc.match(/icon_thumbs(Up|Down)/)?.[1];
    const contenu = bloc.match(/class="content\s*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (!appid || !pouce || !contenu) return null;
    const texte = decoder(contenu.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    return texte ? { appid, pour: pouce === 'Up', texte: texte.slice(0, 2000) } : null;
  }).filter(Boolean);
}

async function getReviews(steamid) {
  verifierId(steamid);
  const page = (n) => demander(`https://steamcommunity.com/profiles/${steamid}/recommended/?l=english&p=${n}`, 'text');
  const premiere = lireReviews(await page(1));
  if (premiere.length < 10) return premiere; // 10 évaluations par page
  const deuxieme = await optionnel(page(2).then(lireReviews));
  const vus = new Set(premiere.map((r) => r.appid));
  return [...premiere, ...(deuxieme || []).filter((r) => !vus.has(r.appid))];
}

async function getBans(steamids) {
  const r = await getJson(`${API}/ISteamUser/GetPlayerBans/v1/?key=${cle()}&steamids=${steamids.join(',')}`);
  return new Map((r?.players || []).map((b) => [b.SteamId, {
    nombre: nb(b.NumberOfVACBans) + nb(b.NumberOfGameBans),
    jours: nb(b.DaysSinceLastBan),
  }]));
}

// ---------- Store : infos de beaucoup de jeux en peu d'appels ----------
// Descripteurs Steam : 3 = contenu sexuel réservé aux adultes, 4 = nudité/sexe fréquents
const ADULTES = new Set([3, 4]);
// Tags jamais utilisés : sexuels, gores, ou qui en diraient trop sur quelqu'un (LGBTQ+, religion)
const TAGS_EXCLUS = new Set([6650, 12095, 9130, 40500, 44868, 180368, 4345, 5228, 4667]);
// Date du Store trompeuse : Counter-Strike 2 y garde celle de CS:GO, les autres celle de leur version finale
// alors qu'on y jouait bien avant (Rust, Bannerlord, Subnautica, Unturned, Don't Starve Together, ARK, Divinity 2, Satisfactory, Baldur's Gate 3)
const DATE_TROMPEUSE = new Set([730, 252490, 261550, 264710, 304930, 322330, 346110, 435150, 526870, 1086940]);
// Modes de jeu du Store : coop (toutes formes), et à plusieurs sur le même écran
const COOP = [9, 38, 39, 48];
const MEME_ECRAN = [24, 37, 39];
const LOT = 100;
const INFOS_TTL = 6 * 60 * 60 * 1000;
const cacheInfos = new Map(); // appid -> { info, exp }
let cacheTags = null;

async function lireNomsTags() {
  if (cacheTags && cacheTags.exp > Date.now()) return cacheTags.noms;
  const lire = async (language) => {
    const r = await optionnel(getJson(`${API}/IStoreService/GetTagList/v1/?language=${language}`));
    return new Map((r?.response?.tags || []).map((t) => [t.tagid, String(t.name).slice(0, 40)]));
  };
  const [fr, en] = await Promise.all([lire('french'), lire('english')]);
  const noms = { fr, en };
  if (fr.size && en.size) cacheTags = { noms, exp: Date.now() + INFOS_TTL };
  return noms;
}

// Bannière officielle du jeu (460 x 215), servie par Steam
function lireImage(a) {
  const chemin = String(a?.asset_url_format || '').replace('${FILENAME}', String(a?.header || ''));
  return /^steam\/apps\/\d+\/[\w/-]+\.(jpg|png|webp)(\?t=\d+)?$/.test(chemin) ? 'https://shared.steamstatic.com/store_item_assets/' + chemin : null;
}

// La toute première sortie : Palworld date de son accès anticipé (2024), pas de sa version finale
const premiereSortie = (r) => { const d = Math.min(...[r?.original_release_date, r?.original_steam_release_date, r?.steam_release_date].map(nb).filter((x) => x > 0)); return Number.isFinite(d) ? d : null; };

function lireInfo(x, noms, nameEn) {
  if (x.success !== 1 || x.visible === false || x.type !== 0 || !x.name) return null;
  const promo = x.best_purchase_option;
  const modes = tableau(x.categories?.supported_player_categoryids);
  const a = (liste) => (modes?.length ? modes.some((m) => liste.includes(m)) : null); // null : inconnu
  const tags = (x.tagids || []).slice(0, 10).filter((t) => !TAGS_EXCLUS.has(t) && noms.fr.has(t));
  return {
    name: String(x.name).slice(0, 100),
    nameEn: String(nameEn || x.name).slice(0, 100), // le Store traduit certains titres
    adult: (x.content_descriptorids || []).some((i) => ADULTES.has(i)),
    tags: tags.map((t) => noms.fr.get(t)),
    tagsEn: tags.map((t) => noms.en.get(t) || noms.fr.get(t)),
    studios: (x.basic_info?.developers || []).map((d) => String(d?.name || '').slice(0, 60)).filter((d) => d && !/\((mac|linux|windows)[^)]*\)/i.test(d)),
    image: lireImage(x.assets),
    note: nb(x.reviews?.summary_filtered?.review_count) >= 500 ? { pct: nb(x.reviews.summary_filtered.percent_positive), nb: nb(x.reviews.summary_filtered.review_count) } : null,
    deck: nb(x.platforms?.steam_deck_compat_category), // 3 vérifié, 2 jouable, 1 non pris en charge, 0 inconnu
    coop: a(COOP),
    memeEcran: a(MEME_ECRAN),
    gratuit: x.is_free === true,
    sortie: DATE_TROMPEUSE.has(x.appid) ? null : premiereSortie(x.release),
    prix: x.is_free ? null : nb(promo?.original_price_in_cents || promo?.final_price_in_cents) / 100 || null,
  };
}

async function getGameInfos(appids) {
  const t = Date.now();
  const res = new Map();
  const manquants = [];
  for (const id of new Set(appids)) {
    if (!Number.isInteger(id) || id <= 0) continue;
    const c = cacheInfos.get(id);
    if (c && c.exp > t) { if (c.info) res.set(id, c.info); } else manquants.push(id);
  }
  if (!manquants.length) return res;

  const noms = await lireNomsTags();
  const lots = [];
  for (let i = 0; i < manquants.length; i += LOT) lots.push(manquants.slice(i, i + LOT));
  const traiter = async () => {
    for (let lot = lots.shift(); lot; lot = lots.shift()) {
      const lire = (language, data_request) => optionnel(getJson(`${API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify({
        ids: lot.map((appid) => ({ appid })), context: { language, country_code: 'FR' }, data_request,
      }))}`));
      const [r, anglais] = await Promise.all([
        lire('french', { include_basic_info: true, include_release: true, include_tag_count: 10, include_assets: true, include_reviews: true, include_platforms: true }),
        lire('english', {}), // juste les titres
      ]);
      const titres = new Map((tableau(anglais?.response?.store_items) || []).map((x) => [x.appid ?? x.id, x.name]));
      const items = tableau(r?.response?.store_items);
      if (!items) continue; // erreur : ces jeux ne seront pas cités
      const lus = new Map(items.map((x) => [x.appid ?? x.id, lireInfo(x, noms, titres.get(x.appid ?? x.id))]));
      for (const id of lot) {
        const info = lus.get(id) || null;
        if (cacheInfos.size >= 20000) cacheInfos.delete(cacheInfos.keys().next().value);
        cacheInfos.set(id, { info, exp: t + INFOS_TTL });
        if (info) res.set(id, info);
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, traiter));
  return res;
}

// Top 100 des jeux les plus joués, dans l'ordre
let populaires = { exp: 0, ids: [] };
async function getPopulaires() {
  if (populaires.exp > Date.now()) return populaires.ids;
  const r = await optionnel(getJson(`${API}/ISteamChartsService/GetMostPlayedGames/v1/`));
  const ids = (tableau(r?.response?.ranks) || []).map((x) => nb(x.appid)).filter(Boolean);
  if (ids.length) populaires = { exp: Date.now() + 3600e3, ids };
  return ids;
}

// Description et captures d'écran tout public, pour quelques jeux seulement (réponses lourdes)
async function getFiches(appids) {
  const lire = async (language, data_request) => {
    const r = await optionnel(getJson(`${API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify({
      ids: appids.slice(0, 30).map((appid) => ({ appid })), context: { language, country_code: 'FR' }, data_request,
    }))}`));
    return new Map((tableau(r?.response?.store_items) || []).map((x) => [x.appid ?? x.id, x]));
  };
  const [fr, en] = await Promise.all([lire('french', { include_basic_info: true, include_screenshots: true }), lire('english', { include_basic_info: true })]);
  const description = (x) => String(x?.basic_info?.short_description || '').slice(0, 600);
  return new Map([...fr].map(([id, x]) => [id, {
    desc: description(x),
    descEn: description(en.get(id)),
    captures: (x.screenshots?.all_ages_screenshots || []).map((c) => String(c?.filename || ''))
      .filter((c) => /^steam\/apps\/\d+\/[\w/-]+\.jpg(\?t=\d+)?$/.test(c)).slice(0, 8)
      .map((c) => 'https://shared.steamstatic.com/store_item_assets/' + c.replace('.jpg', '.600x338.jpg')),
  }]));
}

async function getMetacritic(appid) {
  const r = await optionnel(getJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=metacritic`));
  return nb(r?.[appid]?.data?.metacritic?.score) || null;
}

async function getJoueursEnLigne(appid) {
  const r = await optionnel(getJson(`${API}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appid}`));
  return nb(r?.response?.player_count) || null;
}

// ---------- Succès et statistiques ----------
async function getSucces(appid, steamids) {
  const lireSchema = (l) => optionnel(getJson(`${API}/ISteamUserStats/GetSchemaForGame/v2/?key=${cle()}&appid=${appid}&l=${l}`));
  const [schema, anglais, monde, ...joueurs] = await Promise.all([
    lireSchema('french'),
    lireSchema('english'),
    optionnel(getJson(`${API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`)),
    ...steamids.map((id) => optionnel(getJson(`${API}/ISteamUserStats/GetPlayerAchievements/v1/?key=${cle()}&steamid=${id}&appid=${appid}`))),
  ]);
  const pct = new Map((monde?.achievementpercentages?.achievements || []).map((a) => [a.name, Number(a.percent)]));
  const succesDe = (x) => x?.game?.availableGameStats?.achievements || [];
  const nomsEn = new Map(succesDe(anglais).map((a) => [a.name, String(a.displayName || '').slice(0, 100)]));
  const liste = succesDe(schema)
    .map((a) => ({ id: a.name, nom: String(a.displayName || '').slice(0, 100), nomEn: nomsEn.get(a.name) || String(a.displayName || '').slice(0, 100), pct: pct.get(a.name) ?? null }))
    .filter((a) => a.nom);
  if (!liste.length) return null;
  const parJoueur = new Map();
  steamids.forEach((id, i) => {
    const a = tableau(joueurs[i]?.playerstats?.achievements);
    if (a) parJoueur.set(id, new Map(a.filter((x) => x.achieved).map((x) => [x.apiname, nb(x.unlocktime)])));
  });
  return { appid, liste, joueurs: parJoueur };
}

// Jeux dont on connaît la stat "kills"
const KILLS = {
  730: (s) => s.find((x) => x.name === 'total_kills')?.value,
  440: (s) => {
    const parClasse = s.filter((x) => /^[A-Za-z]+\.accum\.iNumberOfKills$/.test(x.name));
    return parClasse.length ? parClasse.reduce((t, x) => t + nb(x.value), 0) : undefined;
  },
};
async function getKills(appid, steamid) {
  const r = await optionnel(getJson(`${API}/ISteamUserStats/GetUserStatsForGame/v2/?key=${cle()}&steamid=${steamid}&appid=${appid}`));
  const v = KILLS[appid]?.(tableau(r?.playerstats?.stats) || []);
  return Number.isFinite(v) ? v : null;
}

module.exports = {
  getProfil, getPlayerData, getBans, getGameInfos, getMetacritic, getPopulaires, getFiches, getJoueursEnLigne, getSucces, getKills,
  lireReviews, JEUX_KILLS: Object.keys(KILLS).map(Number),
};
