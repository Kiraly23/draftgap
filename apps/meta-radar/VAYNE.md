# Vayne · Dans quels combats le critique prend-il l’avantage ?

Patch 16.24, niveau 13, 10 950 or au total. Écarts de DPS simulé par rapport au trio à l’impact. Le moteur déclenche désormais la recharge du Q au tir renforcé et limite la durée du bonus. Les trois trios sont fixés avant les essais.

| Variante | Départ | Achats | Rune | Or restant |
| --- | --- | --- | --- | --- |
| Impact | Arc de Doran | Terminus → Guinsoo → Jambières → Lame du roi déchu | lames / début | 150 |
| Yun Tal | Arc de Doran | Percepteur → Yun Tal → Jambières → Dominik | lames / début | 50 |
| Faux spectrale | Arc de Doran | Percepteur → Faux spectrale → Jambières → Dominik | lames / début | 0 |

Yun Tal a 81 % de ses cumuls dans la simulation de départ. Le modèle estime cette charge à partir du moment d’achat. Les deux trios critiques partagent le Percepteur et Dominik.

## Effet des hypothèses

| Hypothèse | Yun Tal | Avance > 2 % | Pire cas Yun Tal | Faux spectrale |
| --- | --- | --- | --- | --- |
| Conditions du radar | +18,7 % | 13 / 13 | +5,9 % | +16,0 % |
| Guinsoo déjà chargée | +8,0 % | 12 / 13 | -6,1 % | +5,5 % |
| Yun Tal à moitié chargée | +16,4 % | 13 / 13 | +4,0 % | +16,0 % |
| Yun Tal sans cumul critique | +11,8 % | 10 / 13 | -1,2 % | +16,0 % |
| Sans bonus de dégâts de Dominik lié aux PV | +11,5 % | 8 / 13 | -1,9 % | +9,8 % |
| Déluge et accélération de Yun Tal indisponibles | +17,2 % | 13 / 13 | +3,1 % | +8,7 % |
| Tempo mortel pour les trois builds | +20,7 % | 13 / 13 | +7,8 % | +8,2 % |
| Roulade seule | +13,8 % | 9 / 13 | -3,7 % | +8,3 % |
| Attaques seules, passif W actif | +5,8 % | 7 / 13 | -14,7 % | -13,4 % |
| Attaques seules, Guinsoo chargée et Tempo mortel | -6,8 % | 1 / 13 | -21,2 % | -27,4 % |

Chaque ligne rejoue les 13 situations du radar avec 800 tirages par situation. Les changements s’appliquent aux trois builds quand ils sont concernés. Les cumuls de Guinsoo ne préparent aucun coup fantôme. Les deux dernières lignes isolent les attaques de base et leurs effets.

Sur huit autres séries de 400 tirages par situation, l’écart global de Yun Tal varie de +18,4 % à +18,9 %. Cette plage décrit le bruit de simulation, sans mesurer la justesse des hypothèses.

## Cibles supplémentaires hors sélection

| PV / armure / résistance magique | Standard | Guinsoo chargée | Q seul | Attaques seules, Guinsoo chargée et Tempo |
| --- | --- | --- | --- | --- |
| 2000 / 75 / 50 | +29,1 % | +11,4 % | +12,8 % | +2,0 % |
| 3000 / 130 / 80 | +26,5 % | +14,5 % | +22,6 % | -8,6 % |
| 4000 / 200 / 100 | +11,7 % | +0,1 % | +7,6 % | -6,4 % |
| 5000 / 300 / 140 | +3,1 % | -4,1 % | -0,6 % | -15,2 % |
| 6000 / 400 / 170 | -3,8 % | -11,6 % | -12,1 % | -21,2 % |

Chaque colonne compare Yun Tal au trio à l’impact. Cible isolée pendant 12 s au maximum, 1 200 tirages par case. Les PV bonus fixés pour Dominik sont respectivement 0, 900, 1 600, 2 400 et 3 200. Les PV totaux, l’armure et la résistance magique varient de ±10 % autour des valeurs affichées.

## Ce qui reste à vérifier

Aucun combat réel n’a servi à valider ces écarts. Le modèle simplifie notamment les annulations d’animation, la trajectoire des projectiles, le déplacement, les soins et les contrôles. Il ne chiffre pas la valeur de l’invisibilité ni la probabilité de victoire.

En entraînement, comparer à niveau et or identiques les deux premières lignes du tableau sur cible peu résistante puis sur tank. Garder les mêmes runes, noter les cumuls de Yun Tal, et faire les deux départs de Guinsoo. Mesurer plusieurs combats avec les mêmes sorts et compter les tirs renforcés sur dix secondes.

Reproduction locale avec `bun run vayne` dans `apps/meta-radar`. Voir les [détails du modèle](ADC.md) et le [radar](RADAR.md).
