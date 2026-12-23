'use strict';
// Faux Steam : remplace fetch par des réponses au format de la vraie API. Aucun réseau, aucune clé.
// STEAMLURK_STORE_REEL=1 : les infos publiques des jeux (noms, tags, prix) viennent du vrai Store.

const J = (n) => '7656119000000000' + n;
const T = Math.floor(Date.now() / 1000);
const JOUR = 86400;
const h = (x) => Math.round(x * 60);

const JEUX = {
  730: ['Counter-Strike 2', [1, 2, 3], 'Valve', 1345568400, 0], 440: ['Team Fortress 2', [1, 2, 4], 'Valve', 1191999600, 0],
  570: ['Dota 2', [2, 5, 6], 'Valve', 1373389200, 0], 1245620: ['ELDEN RING', [3, 7, 8], 'FromSoftware, Inc.', 1645744078, 59.99],
  413150: ['Stardew Valley', [9, 10, 2], 'ConcernedApe', 1456509578, 13.99], 550: ['Left 4 Dead 2', [1, 2, 11], 'Valve', 1258434000, 9.69],
  105600: ['Terraria', [10, 2, 12], 'Re-Logic', 1305558000, 9.75], 252490: ['Rust', [2, 12, 3], 'Facepunch Studios', 1518130800, 39.99],
  1091500: ['Cyberpunk 2077', [8, 7, 13], 'CD PROJEKT RED', 1607558400, 59.99], 292030: ['The Witcher 3: Wild Hunt', [8, 7, 13], 'CD PROJEKT RED', 1431961200, 29.99],
  620: ['Portal 2', [13, 14, 2], 'Valve', 1303110000, 9.75], 400: ['Portal', [13, 14], 'Valve', 1191999600, 9.75],
  271590: ['Grand Theft Auto V', [7, 3, 2], 'Rockstar North', 1428969600, 29.99], 1172470: ['Apex Legends', [1, 2, 3], 'Respawn', 1604534400, 0],
  374320: ['DARK SOULS III', [3, 7, 8, 13], 'FromSoftware, Inc.', 1460419200, 59.99], 814380: ['Sekiro: Shadows Die Twice', [3, 8, 13], 'FromSoftware, Inc.', 1553212800, 59.99],
  1888160: ['ARMORED CORE VI FIRES OF RUBICON', [3, 2, 13], 'FromSoftware, Inc.', 1692921600, 59.99], 22380: ['Fallout: New Vegas', [8, 7, 13, 12], 'Obsidian Entertainment', 1287446400, 9.99],
  999: ['JEU ADULTE TEST', [13], 'Studio Adulte', 1600000000, 5],
};
const COOP = [550, 620, 105600, 413150, 252490, 1245620];
const MEME_ECRAN = [550, 620, 413150];
const TAGS = { 1: 'FPS', 2: 'Multijoueur', 3: 'Action', 4: 'Humour', 5: 'MOBA', 6: 'Stratégie', 7: 'Monde ouvert', 8: 'RPG', 9: 'Simulation', 10: 'Graphismes pixel', 11: 'Zombies', 12: 'Survie', 13: 'Jeu solo', 14: 'Réflexion' };
const TAGS_EN = { 1: 'FPS', 2: 'Multiplayer', 3: 'Action', 4: 'Comedy', 5: 'MOBA', 6: 'Strategy', 7: 'Open World', 8: 'RPG', 9: 'Simulation', 10: 'Pixel Graphics', 11: 'Zombies', 12: 'Survival', 13: 'Singleplayer', 14: 'Puzzle' };
const TITRES_EN = { 271590: 'Grand Theft Auto V Legacy' }; // titre différent selon la langue

const jeu = (appid, heures, jours = 30, extra = {}) => ({ appid, name: JEUX[appid][0], playtime_forever: h(heures), rtime_last_played: heures ? T - jours * JOUR : 0, playtime_linux_forever: 0, playtime_mac_forever: 0, playtime_deck_forever: 0, ...extra });
const avis = (appid, pour, texte) => ({ appid, pour, texte });

const JOUEURS = {
  [J('1')]: { nom: 'Alice', cree: 1262304000, niveau: 42, favori: 292030, badges: 31, xp: 9100, amis: { [J('2')]: 1400000000, [J('3')]: 1577836800, '76561199999999999': 1500000000, '76561199999999998': 1510000000 },
    jeux: [jeu(730, 1500, 1, { playtime_2weeks: h(12) }), jeu(1245620, 200, 40), jeu(413150, 80, 90, { playtime_deck_forever: h(30) }), jeu(999, 300), jeu(570, 0), jeu(620, 12, 900), jeu(292030, 95, 400), jeu(105600, 0.4, 700), jeu(252490, 61, 200), jeu(400, 0), jeu(550, 0.2, 600)],
    wishlist: [[1091500, 1650000000], [271590, 1700000000], [440, 1690000000], [374320, 1690000000], [814380, 1690000000]],
    avis: [avis(1245620, true, 'Je suis morte 400 fois contre Malenia.<br>Meilleur jeu de ma vie, signé Alice &amp; son chat.'), avis(730, false, 'Des tricheurs partout, je relance demain'), avis(999, true, 'EVALUATION ADULTE')] },
  [J('2')]: { nom: 'Bob', cree: 1420070400, niveau: 15, badges: 9, xp: 1800, amis: { [J('1')]: 1400000000, [J('3')]: 1600000000, '76561199999999999': 1500000000 }, vac: 1, enCours: 440,
    jeux: [jeu(730, 400, 2, { playtime_2weeks: h(3) }), jeu(440, 900, 0, { playtime_2weeks: h(8) }), jeu(570, 0.5, 1000), jeu(413150, 10, 300), jeu(999, 20), jeu(550, 45, 60), jeu(271590, 130, 80), jeu(1172470, 70, 20), jeu(252490, 0), jeu(620, 0)],
    wishlist: [[1245620, 1645000000], [1091500, 1610000000]],
    avis: [avis(440, true, 'Chapeaux 10/10. Le reste du jeu est correct.'), avis(271590, true, '<span class="bb_spoiler">On vole des voitures</span> avec Alice, que demander de plus')] },
  [J('3')]: { nom: 'Chloé', cree: 1577836800, niveau: 8, badges: 4, xp: 700, amis: { [J('1')]: 1577836800, [J('2')]: 1600000000 },
    jeux: [jeu(1245620, 350, 0, { playtime_2weeks: h(20) }), jeu(413150, 150, 15), jeu(440, 0.3, 500), jeu(1091500, 88, 35), jeu(400, 6, 800), jeu(105600, 210, 5, { playtime_linux_forever: h(5) }), jeu(620, 0)],
    wishlist: [[292030, 1580000000]],
    avis: [avis(105600, true, 'J&#39;ai creusé un trou. Puis un autre trou. 210 heures plus tard, il y a un château.')] },
  [J('4')]: { nom: 'Dan', cree: 1300000000, niveau: 30, prive: true },
};
const PAR_ID = new Map(Object.entries(JOUEURS));
const SUCCES = Array.from({ length: 10 }, (_, i) => ({ name: 'A' + i, displayName: 'Succès n°' + (i + 1), en: 'Achievement #' + (i + 1), percent: String(90 - i * 9) }));

function repondre(u) {
  const q = u.searchParams;
  const id = q.get('steamid') || q.get('steamids');
  const p = PAR_ID.get(id);
  const chemin = u.pathname.split('/').slice(1, 3).join('/');
  if (u.hostname === 'steamcommunity.com') {
    const j = PAR_ID.get(u.pathname.split('/')[2]);
    return (j?.avis || []).map((a) => `<div data-panel="{}" class="review_box"><div class="header">1 person</div><a href="https://steamcommunity.com/id/x/recommended/${a.appid}/"><img src="icon_thumbs${a.pour ? 'Up' : 'Down'}.png"></a><div class="content ">${a.texte}\t</div><div class="posted">x</div></div>`).join('');
  }
  if (u.hostname === 'store.steampowered.com') { const a = q.get('appids'); return { [a]: { success: true, data: { metacritic: { score: 88 } } } }; }
  switch (chemin) {
    case 'ISteamUser/GetPlayerSummaries': return { response: { players: p ? [{ steamid: id, personaname: p.nom, avatarfull: 'https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_full.jpg', timecreated: p.cree, ...(p.enCours ? { gameid: String(p.enCours) } : {}) }] : [] } };
    case 'IPlayerService/GetOwnedGames': return { response: p.prive ? {} : { game_count: p.jeux.length, games: p.jeux } };
    case 'ISteamUser/GetFriendList': return p.amis ? { friendslist: { friends: Object.entries(p.amis).map(([steamid, friend_since]) => ({ steamid, relationship: 'friend', friend_since })) } } : null;
    case 'IPlayerService/GetSteamLevel': return { response: { player_level: p.niveau } };
    case 'IPlayerService/GetBadges': return { response: p.badges ? { badges: Array(p.badges).fill({}), player_xp: p.xp } : {} };
    case 'IPlayerService/GetRecentlyPlayedGames': { const g = (p.jeux || []).filter((x) => x.playtime_2weeks); return { response: p.prive ? {} : { total_count: g.length, games: g } }; }
    case 'IWishlistService/GetWishlist': return { response: p.wishlist ? { items: p.wishlist.map(([appid, date_added], i) => ({ appid, date_added, priority: p.nom === 'Alice' ? i + 1 : 0 })) } : {} };
    case 'IPlayerService/GetFavoriteBadge': return { response: p.favori ? { has_favorite_badge: true, communityitemid: '1', item_type: 5, border_color: 0, appid: p.favori, level: 2 } : { has_favorite_badge: false } };
    case 'ISteamUser/GetPlayerBans': return { players: id.split(',').map((x) => ({ SteamId: x, NumberOfVACBans: PAR_ID.get(x)?.vac || 0, NumberOfGameBans: 0, DaysSinceLastBan: PAR_ID.get(x)?.vac ? 800 : 0 })) };
    case 'IStoreService/GetTagList': return { response: { tags: Object.entries(q.get('language') === 'english' ? TAGS_EN : TAGS).map(([t, name]) => ({ tagid: Number(t), name })) } };
    case 'IStoreBrowseService/GetItems': return { response: { store_items: JSON.parse(q.get('input_json')).ids.map(({ appid }) => {
      const anglais = JSON.parse(q.get('input_json')).context.language === 'english';
      const g = JEUX[appid] && [(anglais && TITRES_EN[appid]) || JEUX[appid][0], ...JEUX[appid].slice(1)];
      return g ? { appid, id: appid, success: 1, visible: true, type: 0, name: g[0], tagids: g[1], categories: { supported_player_categoryids: [2, ...(COOP.includes(appid) ? [9, 38] : []), ...(MEME_ECRAN.includes(appid) ? [24, 39] : [])] }, content_descriptorids: appid === 999 ? [3] : [], basic_info: { short_description: anglais ? `${g[0]} is a made-up test game, with a description long enough to be used as a question.` : `${g[0]} est un jeu fictif de test, avec une description assez longue pour servir de question.`, developers: [{ name: g[2] }] }, release: { steam_release_date: g[3] }, reviews: { summary_filtered: { review_count: 600 + appid, percent_positive: 60 + appid % 39 } }, platforms: { steam_deck_compat_category: 1 + appid % 3 }, screenshots: { all_ages_screenshots: [{ filename: `steam/apps/${appid}/ss_abc.jpg?t=1` }] }, assets: { asset_url_format: 'steam/apps/' + appid + '/${FILENAME}?t=1', header: 'header.jpg' }, ...(g[4] ? { best_purchase_option: { final_price_in_cents: String(g[4] * 50 | 0), original_price_in_cents: String(Math.round(g[4] * 100)) } } : { is_free: true }) } : { appid, id: appid, success: 15 };
    }) } };
    case 'ISteamChartsService/GetMostPlayedGames': return { response: { ranks: [730, 570, 1245620, 440, 252490, 1172470, 271590, 374320, 814380, 1888160, 22380, 999, ...Array.from({ length: 60 }, (_, i) => 5000001 + i)].map((appid, i) => ({ rank: i + 1, appid })) } };
    case 'ISteamUserStats/GetNumberOfCurrentPlayers': return { response: { player_count: Number(q.get('appid')) * 3 + 100, result: 1 } };
    case 'ISteamUserStats/GetSchemaForGame': return { game: { availableGameStats: { achievements: q.get('l') === 'english' ? SUCCES.map((a) => ({ ...a, displayName: a.en })) : SUCCES } } };
    case 'ISteamUserStats/GetGlobalAchievementPercentagesForApp': return { achievementpercentages: { achievements: SUCCES } };
    case 'ISteamUserStats/GetPlayerAchievements': { const n = { Alice: 10, Bob: 4, 'Chloé': 7 }[p.nom]; return { playerstats: { success: true, achievements: SUCCES.map((a, i) => ({ apiname: a.name, achieved: i < n ? 1 : 0, unlocktime: i < n ? p.cree + JOUR * 400 + i * JOUR : 0 })) } }; }
    case 'ISteamUserStats/GetUserStatsForGame': return { playerstats: { stats: [{ name: 'total_kills', value: p.nom === 'Alice' ? 25310 : 6120 }, { name: 'Scout.accum.iNumberOfKills', value: 900 }] } };
    default: return undefined;
  }
}

// Steam confirme (ou non) une signature. sig=bonne : valide ; sig=panne : Steam ne répond pas
function verifierConnexion(opts) {
  const b = new URLSearchParams(opts.body);
  if (b.get('openid.sig') === 'panne') throw new Error('réseau');
  const ok = opts.method === 'POST' && b.get('openid.mode') === 'check_authentication' && b.get('openid.sig') === 'bonne';
  return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${ok}\n`);
}

function installer({ storeReel = false } = {}) {
  const vrai = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(String(url));
    if (!/(^|\.)(steampowered\.com|steamcommunity\.com)$/.test(u.hostname)) return vrai(url, opts);
    if (storeReel && /IStore(Browse)?Service|ISteamCharts|GetNumberOfCurrentPlayers|GetGlobalAch|appdetails/.test(u.pathname)) return vrai(url, opts);
    if (u.pathname === '/openid/login') return verifierConnexion(opts);
    const r = repondre(u);
    if (r === undefined || r === null) return new Response('{}', { status: r === null ? 401 : 404 });
    return typeof r === 'string' ? new Response(r) : Response.json(r);
  };
}

module.exports = { installer, J, JOUEURS };
if (process.env.STEAMLURK_FAUX_STEAM) installer({ storeReel: !!process.env.STEAMLURK_STORE_REEL }); // node -r ./test/faux-steam.js server.js
