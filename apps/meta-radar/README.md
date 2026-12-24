# Meta Radar : moteur mécanique (prototype)

Calcule la puissance de builds à partir des seules règles du jeu, sans winrate ni
popularité. Expérimental : rien dans DraftGap n'utilise ce dossier.

Résultats : [RAPPORT.md](RAPPORT.md).

## Lancer

```sh
bun run extract 16.24                       # nombres du patch, depuis CommunityDragon
bun src/run.ts runes 16.24 kaisa 3 0 6      # tous les builds et toutes les runes, part 0 sur 6
bun run report                              # rapport des six champions, écrit RAPPORT.md
bun src/report.ts kaisa                     # un seul champion, dans out/
bun test
```

Le rapport demande les 6 parts de `runes` pour chaque champion.

## Comment ça marche

- **Formules** : lues dans les fichiers du jeu, pas recopiées. Une formule
  inconnue arrête le calcul au lieu de rendre zéro.
- **Champions** (`src/kits.ts`) : Kai'Sa, Kog'Maw, Jinx, Xayah, Vayne, Ezreal.
- **Combat** : attaque par attaque pendant 15 s au plus, avec armement, recharges,
  mana, cumuls, pénétration et réductions.
- **Recherche** : 153 740 builds de trois objets par champion, avec 8 choix de
  runes et 2 objets de départ. Rien n'est écarté d'après sa popularité, ni avec
  une rune choisie d'avance : le premier essai le faisait et perdait 16 des
  40 meilleurs builds de Kai'Sa.
- **Même or pour tous** : 10 850, objet de départ compris. Le reste achète un
  composant. Le rapport vérifie qu'aucun build écarté ne pouvait gagner.
- **Montée en puissance** : achats composant par composant, avec l'or et le niveau
  médians mesurés à chaque minute (`data/economie.json`).
- **Combats au sort** : critiques, compétences manquées, déplacements, contrôles et
  résistances varient ; les mêmes tirages servent à tous les builds.
- **Compromis** : chaque qualité reste séparée. Un build est écarté seulement si un
  autre fait au moins aussi bien partout. Aucun coefficient.

## Vérifications

`verification/independent.py` est un second simulateur, écrit avec une autre
méthode (pas de 1 ms) et des nombres recopiés des textes du jeu. Sur 188 combats,
dont les builds gagnants (pour Ezreal, le deuxième), les deux donnent le même nombre
d'attaques et moins de 0,03 s d'écart.

Erreurs trouvées et corrigées :

- le bonus de vitesse du E de Kai'Sa durait une attaque de trop ;
- Xayah rappelait parfois ses plumes après la disparition de l'une d'elles ;
- le Q de Vayne effaçait le temps de déplacement entre deux attaques. **Les deux
  simulateurs avaient cette erreur**, repérée par un résultat trop beau.

Cette dernière montre la limite : même auteur, mêmes idées fausses. L'accord écarte
une erreur de calcul, pas une règle du jeu mal comprise. C'est le rôle des essais
ci-dessous.

### À contrôler en mode entraînement (10 minutes)

Kai'Sa, éclats vitesse d'attaque et adaptabilité, **sans** Légende : alacrité.
Règle le niveau, achète, attends la fin des bonus, lis la fiche.

| Essai | Niveau | Objets | Attendu |
|---|---|---|---|
| 1 | 13 | Kraken, Guinsoo, Terminus, jambières | 198 AD, 1,67 attaque/s, Q et E évoluables |
| 2 | 13 | Yun Tal, Dominik, Percepteur, jambières | 228 AD, 1,32 attaque/s, Q évoluable, **pas E** |
| 3 | 13 | Les mêmes et l'arc de Doran | 235 AD, 1,41 attaque/s, **Q et E évoluables** |
| 4 | 13 | Essai 3, évolue E, puis vends l'arc | E reste-t-il évolué ? Le calcul ne le sait pas |
| 5 | 13 | Essai 1, Q sur un mannequin seul à 0 armure | 601 dégâts en tout |
| 6 | 13 | Essai 1, trois attaques sur le même mannequin | 140 de plus au troisième coup |

Les essais 2 et 3 décident de la conclusion principale. Si une valeur diffère, les
résultats de Kai'Sa sont à refaire.

## Archive quotidienne

`src/archive.ts` garde une copie locale des données du jeu (Data Dragon et
CommunityDragon) : un seul exemplaire par contenu, compressé et relu après écriture.
Il s'arrête sous 50 Go libres ou à 5 Go d'archive. Pour le couper, mettre
`"actif": false` dans `config.json`, dans le dossier de l'archive.

Les statistiques de winrate n'y sont pas : elles viennent d'un site qui n'a pas
donné d'accord pour les conserver.

## Limites

- **Soupçon de biais commun** : Yun Tal + Dominik avec la rune Déluge de lames
  gagne ou frôle la première place sur cinq champions sur six. Soit ces objets sont
  sous-joués, soit le modèle les avantage : il note un duel court, contre une cible
  seule et à pleine vie. Non tranché.
- Or limité à 10 850 : un build plus cher n'est pas essayé. Celui d'Ezreal le plus
  joué dépasse de 33 or, on les lui offre.
- Une seule cible dans la note, immobile. Les dégâts de zone ne comptent pas : cela
  défavorise Runaan, les roquettes de Jinx et les plumes de Xayah.
- Compétences laissées de côté : R de Kai'Sa, passif de Kog'Maw, E et passif de Jinx,
  étourdissement de Vayne contre un mur, E d'Ezreal (gardé pour se déplacer). Pour
  Ezreal, le Q n'avance pas non plus les cumuls du Kraken et des autres objets qui
  comptent les attaques.
- Le trajet des projectiles est ignoré ; le rapport montre l'effet d'un délai de
  0,35 s par compétence à viser.
- Les objets des cibles, le temps passé à attaquer, la précision et les contrôles
  sont des hypothèses, pas des mesures.
- Yun Tal est supposé à cumuls pleins. Le rapport montre le résultat sans aucun cumul.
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
