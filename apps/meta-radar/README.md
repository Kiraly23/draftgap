# Meta Radar : moteur mécanique (prototype)

Calcule la puissance de builds à partir des seules règles du jeu, sans winrate ni
popularité. Expérimental : rien dans DraftGap n'utilise ce dossier.

Le [radar des huit ADC](RADAR.md) compare chaque build à une référence du
même champion sur 13 situations. Le tableau classe les pistes selon leur
pire écart de dégâts par seconde. Lire aussi la progression et la survie.
Un changement de patch peut avoir peu d'effet même si le build surpasse
sa référence. La recherche explore les trios voisins des deux repères.
Elle ne couvre pas toutes les combinaisons et ne prédit pas les victoires.

Le [rapport de duel initial](RAPPORT.md) sert de point de départ. Le radar
recalcule les deux repères avec les corrections du temps de lancement des
sorts et de la recharge de la roulade. L’[étude de Vayne](VAYNE.md) fait
varier les charges de Guinsoo et de Yun Tal, les sorts et la résistance des
cibles. Les [profils expérimentaux](ADC.md) de Tristana et Sivir sont
réservés au radar 16.24. Les calculs restent hors de l’application.

## Lancer

```sh
bun run radar                           # régénère RADAR.md avec les données locales 16.23 et 16.24
bun run vayne                           # rejoue les variantes de VAYNE.md
bun run extract 16.24                    # nombres du patch, depuis CommunityDragon
bun src/run.ts 16.24 kaisa recherche 10  # tous les builds, sur 10 processus : 2 à 9 min
bun src/run.ts 16.24 kaisa situations 10 # le meilleur build dans 13 situations : 40 s
bun run report                           # rapport des six champions, écrit RAPPORT.md
bun src/report.ts kaisa                  # un seul champion, dans out/
bun test
bun verification/exhaustive.ts 10        # contre une recherche sans élimination
python verification/independent.py verification/expected.json
```

Le rapport demande `recherche` puis `situations` pour chaque champion. Ces calculs
s'arrêtent d'eux-mêmes si une partie de League of Legends démarre.

## Comment ça marche

- **Formules** : lues dans les fichiers du jeu, pas recopiées. Une formule
  inconnue arrête le calcul au lieu de rendre zéro.
- **Champions** (`src/kits.ts`) : Kai'Sa, Kog'Maw, Jinx, Xayah, Vayne, Ezreal.
- **Combat** : attaque par attaque pendant 15 s au plus, avec armement, recharges,
  mana, cumuls, pénétration et réductions.
- **Recherche** : 155 726 builds de trois objets par champion. Bottes, départ,
  composants et runes sont choisis **ensemble**. Un build n'est écarté que si une
  borne le donne perdant avec 15 % de marge (30 % pour Vayne). **Méthode approchée,
  sans garantie mathématique** : voir « Fiabilité de la recherche ».
- **Même or pour tous** : 10 950, objet de départ (400 ou 450) et potion compris.
- **Cumuls** : Yun Tal et Muramana se chargent selon la minute d'achat, avec trois
  rythmes. Les cumuls de combat se perdent quand on cesse d'attaquer.
- **Quête de tireur** : après elle, les bottes quittent l'inventaire et libèrent un
  emplacement pour un composant.
- **Montée en puissance** : achats composant par composant, avec l'or et le niveau
  médians mesurés à chaque minute (`data/economie.json`). Pour Kai'Sa, les détours
  par un composant qui débloque une évolution sont essayés, revente comprise.
- **Situations** (`src/situations.ts`) : burst, combats de 5 à 15 s, groupe, frontline,
  assassin, cible mobile, interruptions, deux types de support. Chacune a sa note.
- **Biais** (`src/biases.ts`) : cinq hypothèses, les 32 combinaisons essayées.
- **Combats au sort** : critiques, compétences manquées, déplacements, contrôles et
  résistances varient ; les mêmes tirages servent à tous les builds.
- **Compromis** : chaque qualité reste séparée. Un build est écarté seulement si un
  autre fait au moins aussi bien partout. Aucun coefficient.

## Vérifications

`verification/independent.py` est un second simulateur, écrit avec une autre
méthode (pas de 1 ms) et des nombres recopiés des textes du jeu. Sur 206 combats,
dont les builds gagnants, les deux donnent le même nombre
d'attaques et moins de 0,03 s d'écart.

Erreurs trouvées et corrigées :

- le bonus de vitesse du E de Kai'Sa durait une attaque de trop ;
- Xayah rappelait parfois ses plumes après la disparition de l'une d'elles ;
- le Q de Vayne effaçait le temps de déplacement entre deux attaques. **Les deux
  simulateurs avaient cette erreur**, repérée par un résultat trop beau.

Trouvées pendant l'audit du 24 décembre, chacune avec son test :

- Yun Tal et Muramana étaient pleins dès l'achat, et réglés par la même variable ;
- Déluge de lames n'accélérait pas l'attaque qui la déclenche, et ignorait les
  relances d'attaque et sa fin après 3 s ;
- l'effet fantôme de Guinsoo n'avançait pas le Kraken ;
- le Q d'Ezreal n'avançait ni Kraken, ni Guinsoo, ni Yun Tal, ni l'énergie ;
- les cumuls de combat ne se perdaient jamais ;
- les budgets différaient d'un calcul à l'autre, avec un seul composant possible ;
- Vayne lançait son Q juste avant un tir et perdait ce tir : 10 points d'accélération
  allongeaient un combat de 37 % ;
- la létalité du Cyclosabre arrivait après ses propres dégâts.

Vérifiés et justes : Dominik sur tous les types de dégâts, ordre des pénétrations,
troisième coup d'Attaque soutenue.

L'erreur du déplacement montre la limite : même auteur, mêmes idées fausses. L'accord écarte
une erreur de calcul, pas une règle du jeu mal comprise. C'est le rôle des essais
ci-dessous.

### Fiabilité de la recherche

`verification/exhaustive.ts` compare la recherche à un calcul complet, sans aucune
élimination, sur 36 espaces de 12 objets : critique, effets à l'impact, puissance,
hybride AD et AP, objets bon marché et tirage au hasard, pour chaque champion. En
tout 13 738 builds, avec tous leurs composants, départs et runes.

| Question | Résultat |
|---|---|
| Meilleur build | retrouvé 36 fois sur 36 |
| Top 10 | 359 sur 360 |
| Top 100 | 3 584 sur 3 600 ; tous les écarts sur Vayne (13) et Jinx (3) |
| Builds mêlant AD et AP dans le top 100 | 1 822 sur 1 828 |
| Frontière de Pareto, à 10 % du meilleur | complète dans les 36 espaces |
| 8 192 builds éliminés dans l'espace entier, recalculés | aucun n'aurait dû être gardé |

Un écart est un build absent ou noté un peu trop lent. Ces petits espaces éliminent
peu de builds ; la dernière ligne contrôle l'espace entier, mais par sondage.

Ce n'est pas une preuve. Les raccourcis supposent que plus de statistiques n'est
jamais pire, et le simulateur contredit parfois cette règle : une dague de plus
peut décaler l'ordre des sorts et des attaques, et ralentir un combat de 1 à 2 %.
La borne a été dépassée jusqu'à 17 % sur Vayne, 8 % ailleurs.

Le contrôle a fait corriger trois choses, sans changer aucun premier :

- la marge de Vayne, trop juste à 15 %, passe à 30 % ;
- la liste gardait 25 builds et coupait la frontière de Kog'Maw (19 sur 30 dans un
  espace) : elle garde les 100 premiers et tous ceux à 10 % du meilleur ;
- le tri des composants sous-estimait certains builds, jusqu'à 6 % sur Vayne : les
  builds gardés sont recalculés avec tous les achats possibles.

### À contrôler en mode entraînement (10 minutes)

Ces valeurs sont les prévisions du simulateur pour le patch 16.24. Note le patch du
client avant de comparer. Prends Kai'Sa avec Tempo mortel, Coup de grâce, les éclats
de vitesse d'attaque et d'adaptabilité, sans Alacrité ni autre bonus de dégâts.
Monte Q et E au rang 5 et W au rang 1. Attends la fin des bonus temporaires avant
de lire la fiche. Fais l'essai 2 avant le 3, sans avoir évolué E dans cette partie.

| Essai | Niveau | Objets | Attendu |
|---|---|---|---|
| 1 | 13 | Kraken, Guinsoo, Terminus, jambières | 198 AD, 1,67 attaque/s, Q et E évoluables |
| 2 | 13 | Yun Tal, Dominik, Percepteur, jambières | 228 AD, 1,32 attaque/s, Q évoluable, **pas E** |
| 3 | 13 | Les mêmes et l'arc de Doran | 235 AD, 1,41 attaque/s, **Q et E évoluables** |
| 4 | 13 | Essai 3, évolue E, puis vends l'arc | E reste-t-il évolué ? Le calcul ne le sait pas |
| 5 | 13 | Essai 1, Q évolué seul sur un mannequin isolé à 0 armure, sans attaque automatique | Environ 601 dégâts |
| 6 | 13 | Essai 1, trois attaques sans sort ni cumul initial sur un mannequin à 5 000 PV pleins, 0 armure et 0 résistance magique | Environ 1 073 dégâts cumulés |

Au troisième coup, les 140 dégâts de base du Kraken augmentent avec les PV déjà
perdus. Le modèle prévoit environ 159 dégâts de Kraken sur ce mannequin. Le passif
de Kai'Sa varie aussi d'une attaque à l'autre. Relève le total des trois attaques
sur une cible neuve, sans sbire à proximité.

Les essais 2 et 3 contrôlent le seuil du E. Si une valeur diffère à patch et
configuration identiques, il faut vérifier la mécanique avant de conclure.

## Archive quotidienne

`src/archive.ts` garde une copie locale des données du jeu (Data Dragon et
CommunityDragon) : un seul exemplaire par contenu, compressé et relu après écriture.
Il s'arrête sous 50 Go libres ou à 5 Go d'archive. Pour le couper, mettre
`"actif": false` dans `config.json`, dans le dossier de l'archive.

Les statistiques de winrate n'y sont pas : elles viennent d'un site qui n'a pas
donné d'accord pour les conserver.

## Limites

- **Yun Tal, Dominik et Déluge de lames** : aucune erreur trouvée n'explique leur
  succès. Chacun apporte peu (0 à 9 %) une fois remplacé au mieux. L'avance sur les
  builds joués vient surtout de ce que mesure la note : tuer vite une cible seule.
- Le classement général porte sur une seule cible. Runaan et les dégâts de zone ne
  comptent que dans les situations à plusieurs adversaires.
- Les situations partent des 40 meilleurs builds d'un premier tri : le gagnant n'y est
  pas prouvé. Leurs durées, menaces et boucliers sont supposés.
- Compétences laissées de côté : R de Kai'Sa, passif de Kog'Maw, E et passif de Jinx,
  étourdissement de Vayne contre un mur, E d'Ezreal (gardé pour se déplacer).
- Les runes avec le Q d'Ezreal, et la recharge de Déluge de lames, ne sont pas assez
  documentées : le Q ne les avance pas, et la recharge part de la dernière lame.
- L'énergie gagnée en marchant et le déclenchement du Cyclosabre par une compétence
  ne sont pas comptés : ces objets sont un peu sous-notés.
- Le trajet des projectiles est ignoré ; le rapport montre l'effet d'un délai de
  0,35 s par compétence à viser.
- Les objets des cibles, le temps passé à attaquer, la précision et les contrôles
  sont des hypothèses, pas des mesures. Les attaques par sbire aussi.
- L'or vient de parties en Maître et plus : plus bas, tout arrive plus tard.
- Deux paires de bottes seulement (berzerker, sorcier). Pas d'objet défensif.
- Les passifs non calculés sont listés dans `src/items.ts` et marqués * dans le
  rapport.
- Bonus en % supposés multipliés entre eux, règle non confirmée ; le rapport
  montre que cela change peu.
- Aucune conversion entre dégâts et winrate.

Sources : fichiers du jeu via CommunityDragon et Data Dragon ; règles de combat sur
le [wiki officiel](https://wiki.leagueoflegends.com/en-us/) ; builds de repère sur
[OP.GG](https://op.gg/lol/champions/kaisa/build/adc) ; or et niveaux :
[archive Kaggle](data/economie.json), licence MIT. DraftGap n'est pas approuvé
par Riot Games et ne reflète pas ses opinions.
