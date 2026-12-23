<div align="center">

<img src="client/public/icone.svg" alt="" width="88">

# SteamLurk

**The party quiz built from your Steam accounts.**

[Play at steamlurk.lenyet.com](https://steamlurk.lenyet.com) · [Lire en français](README.fr.md)

[![AGPL-3.0 license](https://img.shields.io/badge/license-AGPL--3.0-1a7fd0)](LICENSE)
![Node 24](https://img.shields.io/badge/node-24-5c8a14)

## Disclaimer

This project is entirely vibecoded, I made it open source in case anybody would want to self-host it, or improve on it for their friend group without having to spend 20$ on a Claude subscription

</div>

![A question: who wrote this review of Counter-Strike 2?](docs/captures/question-en.png)

Who wrote this review? Who has the largest share of games they never launched? How many hours does Bob have in Counter-Strike 2? SteamLurk reads the public data of your Steam accounts and turns it into a quiz for 2 to 8 players, right in the browser. The site is in English and French, and each player in a room plays in their own language.

## How to play

1. Sign in with Steam.
2. Create a room and send the link or the code to your friends.
3. The host chooses the number of questions (5 to 25) and the time to answer (10 to 30 seconds). Default: 15 questions, 15 seconds each. They can also ban question topics.
4. Answer as fast as you can.

For the game to ask questions about you, "Game details" must be public in your [Steam privacy settings](https://steamcommunity.com/my/edit/settings). You can still play with a private profile, but very few questions will be about you.

| Home | Answer | Final ranking |
|---|---|---|
| ![Home page](docs/captures/accueil-en.png) | ![Answer and points earned](docs/captures/reponse-en.png) | ![Final ranking](docs/captures/classement-en.png) |

## The questions

More than 120 types of questions, in 18 categories:

- **About the players**: reviews, playtime, library, recent activity, wishlist, friends, achievements, kills, favourite genres, Steam Deck, library value, profile.
- **About the games**: screenshots and descriptions to recognise, ratings, prices, release dates, studios, the history of Steam and video games.
- **About bans**: only if every player in the room agrees.

Wrong answers are picked among games that resemble the right one, so you can't guess by elimination.

### Points

| Part | Points |
|---|---|
| Right answer | 500 |
| Speed | up to 250 |
| Answer order | 250 for the first player, 150 for the second, 90 for the third, then less and less |

For number questions, the closer the answer, the more it earns. A fast wrong answer never takes anyone's place.

## Privacy

- You sign in on Steam's own website. SteamLurk never sees your password.
- Other players' browsers never receive your SteamID, your friends list, or the answers before they are revealed.
- Raw Steam data is not stored. Questions are erased when the game ends, and the room after 2 hours.
- Adult-only games are never mentioned.

## Run it locally

You need [Node.js 24](https://nodejs.org) and a [Steam API key](https://steamcommunity.com/dev/apikey).

```sh
git clone https://github.com/nleyet/SteamLurk.git
cd SteamLurk
npm install
cp .env.example .env   # fill in STEAM_API_KEY and SESSION_SECRET (a long random string)
npm run dev            # http://localhost:3000
npm test
```

Locally, rooms are kept in memory, so you don't need Redis. The tests use a fake Steam and need no key.

<details>
<summary><b>Deploy on Vercel</b></summary>

1. Import the repository into a Vercel project.
2. Under **Storage**, create an **Upstash for Redis** database and connect it to the project. It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Redis is required online, because Vercel runs several servers that don't share memory.
3. Add the environment variables `STEAM_API_KEY`, `SESSION_SECRET`, `BASE_URL` (the site's address) and `BEHIND_PROXY=1`.

</details>

## The code

Node.js and Express server, React and Tailwind CSS interface, rooms shared through Redis. Names and comments in the code are in French.

| File | Role |
|---|---|
| `server.js` | Site, Steam sign-in and the `/api/salon/*` API |
| `session.js` | Session in a signed cookie |
| `stockage.js` | Rooms in Redis (online) or in memory (locally) |
| `rooms.js` | Room rules and game flow |
| `steam.js` | Steam API, Store and reviews |
| `langues.js` | Server texts in French and English |
| `questions.js` | Every question type and the scoring |
| `trivia.js` | Steam and video game trivia |
| `client/` | Interface, built into `public/` |
| `test/` | Tests, with a fake Steam |

**Add a question**: write one more function in `CATEGORIES` (`questions.js`). It returns `null` when data is missing. Its texts are written in both languages: `t('Qui possède {jeu} ?', 'Who owns {jeu}?', { jeu })`. For wrong answers, use `proches()` (similar games) instead of a random pick. The data already used, and what is left to explore, is listed in [docs/donnees-steam.md](docs/donnees-steam.md) (in French).

## Author

[lenyet](https://github.com/nleyet).

## License

[AGPL-3.0](LICENSE). You may reuse and modify the code, provided you publish your changes under the same license, including when you offer it as an online service.

SteamLurk is not affiliated with or endorsed by Valve. Steam and the Steam logo are trademarks of Valve Corporation. Game images belong to their publishers.
