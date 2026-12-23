# Données Steam

Ce que le jeu lit dans l'API Steam et le Store (`steam.js`), et ce qui pourrait encore servir à de nouvelles questions.

## Utilisées

| Source | Données | Exemple de question | Condition |
|---|---|---|---|
| `ISteamUser/GetPlayerSummaries` | Pseudo, avatar, date de création du compte, jeu en cours | Qui a le compte Steam le plus ancien ? | Profil public |
| `IPlayerService/GetSteamLevel` | Niveau Steam | Qui a le niveau Steam le plus élevé ? | Profil public |
| `IPlayerService/GetBadges` | Nombre de badges, XP | Qui a le plus de badges Steam ? | Profil public |
| `IPlayerService/GetOwnedGames` | Jeux possédés, heures (total, 2 semaines, Linux, Mac, Steam Deck), dernière partie | Qui a le plus d'heures sur Steam Deck ? | Détails des jeux publics |
| `IPlayerService/GetRecentlyPlayedGames` | Jeux des 2 dernières semaines | Qui a joué à ce jeu ces 2 dernières semaines ? | Détails des jeux publics |
| `IWishlistService/GetWishlist` | Jeux souhaités, date d'ajout | Qui a ce jeu dans sa wishlist ? | Wishlist publique |
| `ISteamUser/GetFriendList` | Nombre d'amis, amitiés entre joueurs présents et leur date | Quel duo est ami sur Steam depuis le plus longtemps ? | Liste d'amis publique |
| `ISteamUser/GetPlayerBans` | Nombre de bans VAC et de jeu, jours depuis le dernier | Qui a déjà reçu au moins un ban ? | Accord de tout le salon |
| `ISteamUserStats/GetPlayerAchievements`, `GetSchemaForGame`, `GetGlobalAchievementPercentagesForApp` | Succès débloqués, date, rareté mondiale | Qui possède le succès le plus rare ? | Détails des jeux publics, 3 jeux par partie |
| `ISteamUserStats/GetUserStatsForGame` | Kills | Qui a le plus de kills sur Counter-Strike 2 ? | Counter-Strike 2 et Team Fortress 2 |
| `ISteamUserStats/GetNumberOfCurrentPlayers` | Joueurs connectés | Lequel de ces jeux a le plus de joueurs connectés ? | Aucune |
| `ISteamChartsService/GetMostPlayedGames` | Top 100 des jeux les plus joués | Lequel de ces jeux est le mieux classé ? | Aucune |
| `IStoreBrowseService/GetItems`, `IStoreService/GetTagList` | Nom, étiquettes, studios, prix, note, date de sortie, compatibilité Steam Deck, description, captures d'écran, contenu adulte | De quel jeu vient cette image ? | Aucune |
| `store.steampowered.com/api/appdetails` | Note Metacritic | Quelle est la note Metacritic de ce jeu ? | Pas noté pour tous les jeux |
| Page publique des évaluations du profil | Texte et avis, positif ou négatif | Qui a écrit cette évaluation ? | Profil public |

Les évaluations n'ont pas d'API officielle. Si Steam change cette page, ces questions disparaissent et le reste continue de fonctionner. Le contenu adulte sert seulement à exclure les jeux concernés.

## Pas encore utilisées

| Source | Données | Idée de question |
|---|---|---|
| `ISteamUser/GetPlayerSummaries` | Statut en ligne, dernière déconnexion | Qui s'est déconnecté de Steam le plus récemment ? |
| `IPlayerService/GetFavoriteBadge` | Badge favori | À qui appartient ce badge ? |
| `IWishlistService/GetWishlist` | Priorité | Quel est le jeu n° 1 de la wishlist de ce joueur ? |
| `ISteamUser/GetPlayerBans` | Ban de la communauté ou des échanges | Qui est interdit d'échanges ? (avec l'accord du salon) |
