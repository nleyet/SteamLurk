<div align="center">

<img src="client/public/icone.svg" alt="" width="88">

# SteamLurk

**Le quiz entre amis basé sur vos comptes Steam.**

[Jouer sur steamlurk.lenyet.com](https://steamlurk.lenyet.com) · [Read in English](README.md)

[![Licence AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-1a7fd0)](LICENSE)
![Node 24](https://img.shields.io/badge/node-24-5c8a14)

## Avertissement

Ce projet est ENTIÈREMENT vibecodé, je l'ai rendu open-source dans le cas où quelqu'un souhaiterait le self-host, ou pour l'améliorer, jouer avec son groupe d'amis... sans avoir à dépenser 20€ dans un abonnement Claude

</div>

![Une question : qui a écrit cette évaluation sur Counter-Strike 2 ?](docs/captures/question-fr.png)

Qui a écrit cette évaluation ? Qui a la plus grande part de jeux jamais lancés ? Combien d'heures Bob a-t-il sur Counter-Strike 2 ? SteamLurk lit les données publiques de vos comptes Steam et en tire un quiz pour 2 à 8 joueurs, directement dans le navigateur. Le site est en français et en anglais, et chaque joueur d'un salon joue dans sa langue.

## Comment jouer

1. Connectez-vous avec Steam.
2. Créez un salon et envoyez le lien ou le code à vos amis.
3. L'hôte choisit le nombre de questions (de 5 à 25) et le temps pour répondre (de 10 à 30 secondes). Par défaut : 15 questions de 15 secondes. Il peut aussi bannir des thèmes de questions.
4. Répondez, le plus vite possible.

Pour que le jeu puisse poser des questions sur vous, le réglage « Détails des jeux » doit être public dans vos [paramètres de confidentialité Steam](https://steamcommunity.com/my/edit/settings). Avec un profil privé, vous pouvez jouer quand même, mais très peu de questions vous concerneront.

| Accueil | Réponse | Classement |
|---|---|---|
| ![Page d'accueil](docs/captures/accueil-fr.png) | ![Réponse et points gagnés](docs/captures/reponse-fr.png) | ![Classement final](docs/captures/classement-fr.png) |

## Les questions

Plus de 120 types de questions, répartis en 18 catégories :

- **Sur les joueurs** : évaluations, heures de jeu, bibliothèque, activité récente, wishlist, amis, succès, kills, genres préférés, Steam Deck, valeur de la bibliothèque, profil.
- **Sur les jeux** : captures d'écran et descriptions à reconnaître, notes, prix, dates de sortie, studios, histoire de Steam et du jeu vidéo.
- **Sur les bans** : uniquement si tous les joueurs du salon donnent leur accord.

Les mauvaises réponses sont choisies parmi des jeux qui ressemblent au bon, pour qu'on ne puisse pas deviner par élimination.

### Les points

| Part | Points |
|---|---|
| Bonne réponse | 500 |
| Rapidité | jusqu'à 250 |
| Ordre de réponse | 250 pour le premier, 150 pour le deuxième, 90 pour le troisième, puis de moins en moins |

Pour une question chiffrée, plus la réponse est proche, plus elle rapporte. Répondre faux très vite ne prend la place de personne.

## Vie privée

- La connexion se fait sur le site de Steam. SteamLurk ne voit jamais votre mot de passe.
- Le navigateur des autres joueurs ne reçoit ni votre SteamID, ni votre liste d'amis, ni les réponses avant la révélation.
- Les données Steam brutes ne sont pas stockées. Les questions sont effacées à la fin de la partie, et le salon au bout de 2 heures.
- Les jeux réservés aux adultes ne sont jamais cités.

## Lancer le projet en local

Il faut [Node.js 24](https://nodejs.org) et une [clé d'API Steam](https://steamcommunity.com/dev/apikey).

```sh
git clone https://github.com/nleyet/SteamLurk.git
cd SteamLurk
npm install
cp .env.example .env   # remplir STEAM_API_KEY et SESSION_SECRET (une longue chaîne aléatoire)
npm run dev            # http://localhost:3000
npm test
```

En local, les salons restent en mémoire : pas besoin de Redis. Les tests utilisent un faux Steam et n'ont pas besoin de clé.

<details>
<summary><b>Mettre en ligne sur Vercel</b></summary>

1. Importez le dépôt dans un projet Vercel.
2. Dans **Storage**, créez une base **Upstash for Redis** et connectez-la au projet. Elle ajoute `KV_REST_API_URL` et `KV_REST_API_TOKEN`. Redis est obligatoire en ligne, car Vercel lance plusieurs serveurs qui ne partagent pas leur mémoire.
3. Ajoutez les variables d'environnement `STEAM_API_KEY`, `SESSION_SECRET`, `BASE_URL` (l'adresse du site) et `BEHIND_PROXY=1`.

</details>

## Le code

Serveur Node.js et Express, interface React et Tailwind CSS, salons partagés dans Redis.

| Fichier | Rôle |
|---|---|
| `server.js` | Site, connexion Steam et API `/api/salon/*` |
| `session.js` | Session dans un cookie signé |
| `stockage.js` | Salons dans Redis (en ligne) ou en mémoire (en local) |
| `rooms.js` | Règles du salon et déroulement d'une partie |
| `steam.js` | API Steam, Store et évaluations |
| `langues.js` | Textes du serveur en français et en anglais |
| `questions.js` | Tous les types de questions et le barème |
| `trivia.js` | Culture générale Steam et jeux vidéo |
| `client/` | Interface, compilée dans `public/` |
| `test/` | Tests, avec un faux Steam |

**Ajouter une question** : écrivez une fonction de plus dans `CATEGORIES` (`questions.js`). Elle renvoie `null` si les données manquent. Ses textes s'écrivent dans les deux langues : `t('Qui possède {jeu} ?', 'Who owns {jeu}?', { jeu })`. Pour les mauvaises réponses, utilisez `proches()` plutôt qu'un tirage au hasard. La liste des données utilisées et de celles qui restent à exploiter est dans [docs/donnees-steam.md](docs/donnees-steam.md).

## Auteur

[lenyet](https://github.com/nleyet).

## Licence

[AGPL-3.0](LICENSE). Vous pouvez réutiliser et modifier le code, à condition de publier vos modifications sous la même licence, y compris si vous le proposez comme un service en ligne.

SteamLurk n'est ni affilié à Valve, ni approuvé par Valve. Steam et le logo Steam sont des marques de Valve Corporation. Les images des jeux appartiennent à leurs éditeurs.
