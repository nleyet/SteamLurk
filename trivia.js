'use strict';
// Culture générale Steam et jeux vidéo : uniquement des faits qui ne changent pas.
// Les mauvaises réponses viennent du même univers que la bonne : il faut savoir, pas éliminer.
// Un texte qui change d'une langue à l'autre s'écrit t('français', 'anglais') ; un nom propre reste tel quel.

const { t } = require('./langues');

// [question, année]
const ANNEES = [
  [t('En quelle année Valve a lancé Steam ?', 'In what year did Valve launch Steam?'), 2003],
  [t('En quelle année Valve a été fondée ?', 'In what year was Valve founded?'), 1996],
  [t('En quelle année est sorti le premier Half-Life ?', 'In what year was the first Half-Life released?'), 1998],
  [t('En quelle année est sortie la première bêta du mod Counter-Strike ?', 'In what year was the first beta of the Counter-Strike mod released?'), 1999],
  [t('En quelle année est sorti Half-Life 2 ?', 'In what year was Half-Life 2 released?'), 2004],
  [t('En quelle année Garry\'s Mod a commencé à être vendu sur Steam ?', 'In what year did Garry\'s Mod go on sale on Steam?'), 2006],
  [t('En quelle année est sorti le premier Portal ?', 'In what year was the first Portal released?'), 2007],
  [t('En quelle année est sorti le premier Left 4 Dead ?', 'In what year was the first Left 4 Dead released?'), 2008],
  [t('En quelle année Steam est arrivé sur Mac ?', 'In what year did Steam come to Mac?'), 2010],
  [t('En quelle année Steam est arrivé sur Linux ?', 'In what year did Steam come to Linux?'), 2013],
  [t('En quelle année Valve a ouvert le Steam Workshop ?', 'In what year did Valve open the Steam Workshop?'), 2011],
  [t('En quelle année Team Fortress 2 est devenu gratuit ?', 'In what year did Team Fortress 2 become free?'), 2011],
  [t('En quelle année Valve a lancé Steam Greenlight ?', 'In what year did Valve launch Steam Greenlight?'), 2012],
  [t('En quelle année Steam Direct a remplacé Steam Greenlight ?', 'In what year did Steam Direct replace Steam Greenlight?'), 2017],
  [t('En quelle année l\'accès anticipé est arrivé sur Steam ?', 'In what year did Early Access come to Steam?'), 2013],
  [t('En quelle année CS:GO est devenu gratuit ?', 'In what year did CS:GO become free?'), 2018],
  [t('En quelle année a eu lieu le premier The International de Dota 2 ?', 'In what year was the first Dota 2 The International held?'), 2011],
  [t('En quelle année les cartes à échanger sont arrivées sur Steam ?', 'In what year did trading cards come to Steam?'), 2013],
  [t('En quelle année Steam a commencé à rembourser les jeux sur simple demande ?', 'In what year did Steam start refunding games on request?'), 2015],
  [t('En quelle année est sorti le tout premier Steam Controller ?', 'In what year was the very first Steam Controller released?'), 2015],
  [t('En quelle année Valve a lancé Proton ?', 'In what year did Valve launch Proton?'), 2018],
  [t('En quelle année est sorti le casque VR Valve Index ?', 'In what year was the Valve Index VR headset released?'), 2019],
  [t('En quelle année est sorti Half-Life: Alyx ?', 'In what year was Half-Life: Alyx released?'), 2020],
  [t('En quelle année le Steam Deck est sorti ?', 'In what year was the Steam Deck released?'), 2022],
  [t('En quelle année Counter-Strike 2 a remplacé CS:GO ?', 'In what year did Counter-Strike 2 replace CS:GO?'), 2023],
];

// [question, bonne réponse, 3 mauvaises]
const CHOIX = [
  [t('Qui a cofondé Valve avec Gabe Newell, avant de partir en 2000 ?', 'Who co-founded Valve with Gabe Newell, before leaving in 2000?'), 'Mike Harrington', ['Marc Laidlaw', 'Robin Walker', 'Erik Wolpaw']],
  [t('Où travaillaient les fondateurs de Valve juste avant ?', 'Where did Valve\'s founders work right before?'), 'Microsoft', ['id Software', 'Sierra', 'Electronic Arts']],
  [t('Qui a créé le mod Counter-Strike avec Jess Cliffe ?', 'Who created the Counter-Strike mod with Jess Cliffe?'), 'Minh Le', ['Robin Walker', 'John Cook', 'Adam Foster']],
  [t('Quel pseudo porte le développeur de DotA recruté par Valve pour faire Dota 2 ?', 'What alias does the DotA developer hired by Valve to make Dota 2 go by?'), 'IceFrog', ['Guinsoo', 'Pendragon', 'Notch']],
  [t('Quel éditeur a sorti le premier Half-Life en boîte ?', 'Which publisher released the first Half-Life in stores?'), 'Sierra', ['Activision', 'Electronic Arts', 'Eidos']],
  [t('Le moteur du premier Half-Life est dérivé de celui de quel jeu ?', 'The engine of the first Half-Life is derived from the engine of which game?'), 'Quake', ['Doom', 'Unreal', 'Duke Nukem 3D']],
  [t('Comment s\'appelle le moteur du premier Half-Life ?', 'What is the name of the first Half-Life\'s engine?'), 'GoldSrc', ['Source', 'id Tech 3', 'Build']],
  [t('Le tout premier Team Fortress était un mod de quel jeu ?', 'The very first Team Fortress was a mod of which game?'), 'Quake', ['Half-Life', 'Unreal Tournament', 'Doom II']],
  [t('Quel jeu étudiant a donné naissance à Portal ?', 'Which student game led to Portal?'), 'Narbacular Drop', ['Tag: The Power of Paint', 'The Ball', 'Perspective']],
  [t('Quel jeu étudiant a inspiré les gels de Portal 2 ?', 'Which student game inspired the gels in Portal 2?'), 'Tag: The Power of Paint', ['Narbacular Drop', 'de Blob', 'Splatoon']],
  [t('Quel studio a créé le premier Left 4 Dead avec Valve ?', 'Which studio created the first Left 4 Dead with Valve?'), 'Turtle Rock Studios', ['Gearbox Software', 'Hidden Path Entertainment', 'Ritual Entertainment']],
  [t('Quel studio a codéveloppé CS:GO avec Valve ?', 'Which studio co-developed CS:GO with Valve?'), 'Hidden Path Entertainment', ['Turtle Rock Studios', 'Gearbox Software', 'Ritual Entertainment']],
  [t('Quel fut le premier jeu d\'un autre studio vendu sur Steam ?', 'What was the first game from another studio sold on Steam?'), 'Rag Doll Kung Fu', ['Garry\'s Mod', 'Psychonauts', 'Audiosurf']],
  [t('Qui prête sa voix à GLaDOS en version originale ?', 'Who voices GLaDOS in the original version?'), 'Ellen McLain', ['Merle Dandridge', 'Jennifer Hale', 'Courtenay Taylor']],
  [t('Qui prête sa voix à Cave Johnson dans Portal 2 en version originale ?', 'Who voices Cave Johnson in Portal 2 in the original version?'), 'J. K. Simmons', ['Stephen Merchant', 'Ron Perlman', 'Mark Hamill']],
  [t('Qui a composé « Still Alive », la chanson de fin de Portal ?', 'Who wrote “Still Alive”, the ending song of Portal?'), 'Jonathan Coulton', ['Mike Morasky', 'Kelly Bailey', 'Jeremy Soule']],
  [t('Dans Half-Life 2, dans quelle ville arrive le train de Gordon Freeman ?', 'In Half-Life 2, in which city does Gordon Freeman\'s train arrive?'), t('Cité 17', 'City 17'), [t('Cité 13', 'City 13'), t('Cité 24', 'City 24'), t('Cité 8', 'City 8')]],
  [t('Comment s\'appelle le monde d\'où viennent les créatures du premier Half-Life ?', 'What is the name of the world the creatures of the first Half-Life come from?'), 'Xen', ['Nihilanth', 'Zebes', 'Ravenholm']],
  [t('Sur quelle distribution Linux est basé le SteamOS du Steam Deck ?', 'Which Linux distribution is the Steam Deck\'s SteamOS based on?'), 'Arch Linux', ['Debian', 'Ubuntu', 'Fedora']],
  [t('Sur quelle distribution Linux était basée la toute première version de SteamOS ?', 'Which Linux distribution was the very first version of SteamOS based on?'), 'Debian', ['Arch Linux', 'Fedora', 'Gentoo']],
  [t('Proton, l\'outil de Valve, est basé sur quel logiciel libre ?', 'Which open-source software is Valve\'s Proton based on?'), 'Wine', ['QEMU', 'VirtualBox', 'DOSBox']],
  [t('Dans quel jeu affronte-t-on l\'IA SHODAN ?', 'In which game do you face the AI SHODAN?'), 'System Shock', ['Deus Ex', 'SOMA', 'Dead Space']],
  [t('Dans BioShock, qui a fondé la ville de Rapture ?', 'In BioShock, who founded the city of Rapture?'), 'Andrew Ryan', ['Frank Fontaine', 'Sander Cohen', 'Zachary Comstock']],
  [t('Dans ELDEN RING, qui est le frère jumeau de Malenia ?', 'In ELDEN RING, who is Malenia\'s twin brother?'), 'Miquella', ['Radahn', 'Morgott', 'Mohg']],
  [t('Dans Cyberpunk 2077, de quel groupe Johnny Silverhand était le chanteur ?', 'In Cyberpunk 2077, which band was Johnny Silverhand the singer of?'), 'Samurai', ['Maelstrom', 'Us Cracks', 'Tyger Claws']],
  [t('Dans The Witcher 3, de quelle école de sorceleurs vient Geralt ?', 'In The Witcher 3, which witcher school does Geralt come from?'), t('L\'école du Loup', 'School of the Wolf'), [t('L\'école du Chat', 'School of the Cat'), t('L\'école du Griffon', 'School of the Griffin'), t('L\'école de l\'Ours', 'School of the Bear')]],
  [t('Dans Stardew Valley, qui dirige le supermarché Joja ?', 'In Stardew Valley, who runs JojaMart?'), 'Morris', ['Pierre', 'Lewis', 'Gus']],
  [t('Quel est le boss final de Terraria ?', 'What is the final boss of Terraria?'), t('Le Seigneur de la Lune', 'Moon Lord'), ['Plantera', t('Le Golem', 'Golem'), t('Le Mur de chair', 'Wall of Flesh')]],
  [t('Dans Skyrim, quel dragon affronte-t-on à la fin de la quête principale ?', 'In Skyrim, which dragon do you face at the end of the main quest?'), 'Alduin', ['Paarthurnax', 'Odahviing', 'Durnehviir']],
  [t('Quel studio a créé Among Us ?', 'Which studio created Among Us?'), 'Innersloth', ['Mediatonic', 'Landfall', 'Psyonix']],
  [t('Quel studio a créé Rocket League ?', 'Which studio created Rocket League?'), 'Psyonix', ['Mediatonic', 'Respawn', 'Ghost Games']],
];

// [question, réponse, unité (mot de MOTS dans langues.js, ou symbole), tolérance]
const CHIFFRES = [
  [t('Dans Counter-Strike 2, combien de secondes met la bombe à exploser en compétitif ?', 'In Counter-Strike 2, how many seconds does the bomb take to explode in competitive?'), 40, 's', 10],
  [t('Dans CS:GO, combien coûte l\'AWP ?', 'In CS:GO, how much does the AWP cost?'), 4750, '$', 1000],
  [t('Dans CS:GO, combien coûte l\'AK-47 ?', 'In CS:GO, how much does the AK-47 cost?'), 2700, '$', 700],
  [t('Dans CS:GO en compétitif, combien d\'argent un joueur peut avoir au maximum ?', 'In competitive CS:GO, what is the maximum amount of money a player can have?'), 16000, '$', 5000],
  [t('Combien de jours après l\'achat peut-on se faire rembourser un jeu sur Steam ?', 'How many days after purchase can a game be refunded on Steam?'), 14, 'jour', 7],
  [t('Quel est le niveau maximum d\'un personnage dans ELDEN RING ?', 'What is the maximum character level in ELDEN RING?'), 713, null, 300],
  [t('Combien de jours dure une saison dans Stardew Valley ?', 'How many days does a season last in Stardew Valley?'), 28, 'jour', 7],
  [t('Combien de grammes pèse le tout premier Steam Deck (écran LCD) ?', 'How many grams does the very first Steam Deck (LCD screen) weigh?'), 669, 'g', 150],
  [t('En combien de châtelleries est divisé Bordeciel, dans Skyrim ?', 'How many holds is Skyrim divided into?'), 9, 'chatellerie', 4],
];

module.exports = { ANNEES, CHOIX, CHIFFRES };
