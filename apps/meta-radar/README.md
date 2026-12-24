# Meta Radar : moteur mécanique (prototype)

Calcule la puissance de builds à partir des seules règles du jeu, sans winrate ni
popularité. Expérimental : rien dans DraftGap n'utilise ce dossier.

Résultats : [RAPPORT.md](RAPPORT.md).

## Lancer

```sh
bun run extract 16.24                          # nombres du patch, depuis CommunityDragon
bun src/run.ts tout 16.24 kaisa 3 0 3          # toutes les combinaisons, part 0 sur 3
bun src/run.ts étapes 16.24 kaisa 5 60         # recherche rapide, 60 builds gardés
bun run report                                 # écrit RAPPORT.md
bun test
```

Le rapport demande, pour chaque champion : `tout` en 3 parts sur 16.24 et
`étapes … 3 60` sur 16.23.

## Comment ça marche

- **Formules** : lues dans les fichiers du jeu, pas recopiées. Une formule
  inconnue arrête le calcul au lieu de rendre zéro.
- **Combat** : attaque par attaque pendant 15 s au plus, avec armement, recharges,
  mana, cumuls, pénétration et réductions.
- **Neuf situations** : trois cibles (fragile, combattant, tank) et trois
  conditions (parfait, réaliste, difficile).
- **Recherche** : 74 objets offensifs, choisis par leurs statistiques et jamais
  par leur popularité. À 3 objets, tout est essayé : 153 740 builds en 20 s
  sur trois processus. À 5 objets, on ajoute un objet à la fois. À 3 objets, cette
  recherche rapide retrouve les 10 meilleurs builds de chaque condition, et au
  moins 197 des 200 meilleurs en conditions réalistes. Elle peut rater un build
  brillant dans une seule situation (une des neuf, pour Kai'Sa).

## Vérifications

`verification/independent.py` est un second simulateur, écrit avec une autre
méthode (pas de 1 ms) et des nombres recopiés des textes du jeu. Huit combats
donnent le même nombre d'attaques et moins de 0,03 s d'écart. Les deux ont le même
auteur : ils écartent une erreur de calcul, pas une règle du jeu mal comprise.

### À contrôler en mode entraînement

Kai'Sa niveau 13, Kraken + Guinsoo + Terminus + jambières, éclats vitesse
d'attaque et adaptabilité, sans Légende : alacrité.

| À lire | Attendu |
|---|---|
| Dégâts d'attaque | 198 |
| Vitesse d'attaque au repos | 1,67 |
| Q évolué, tous les projectiles sur une cible, avant armure | 601 |
| Passif sans marque, avant résistance | 26 |
| Troisième coup du Kraken, cible à pleine vie, avant armure | 140 |

## Limites

- Une seule cible, immobile. Portée, mobilité, survie, contrôles et dégâts de zone
  ne comptent pas dans la note.
- Le trajet des projectiles est ignoré ; le rapport montre l'effet d'un délai de
  0,35 s par compétence à viser.
- Les objets des cibles, la part de temps passée à attaquer (75 % et 50 %) et la
  précision (65 % et 40 %) sont des hypothèses, pas des mesures.
- 18 % de vitesse d'attaque des runes sont supposés acquis à tous les paliers.
- Deux paires de bottes seulement (berzerker, sorcier). Pas de défense.
- Les passifs non calculés sont listés dans `src/items.ts` et marqués * dans le
  rapport.
- Bonus en % supposés multipliés entre eux, règle non confirmée ; le rapport
  montre que cela change peu.
- Aucune conversion entre dégâts et winrate.

Sources : fichiers du jeu via CommunityDragon et Data Dragon ; règles de combat sur
le [wiki officiel](https://wiki.leagueoflegends.com/en-us/) ; builds de repère sur
[OP.GG](https://op.gg/lol/champions/kaisa/build/adc). DraftGap n'est pas approuvé
par Riot Games et ne reflète pas ses opinions.
