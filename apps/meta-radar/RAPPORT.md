# Moteur mécanique : résultats

> Rapport historique antérieur à la correction des sorts qui touchent après la fin du combat. Le [radar multi-situations](RADAR.md) recalcule les comparaisons avec cette correction.

Patch 16.24. Fichier produit par `bun run report`.

| | |
|---|---|
| **Simulé** | Toutes les vitesses, dégâts et probabilités ci-dessous |
| **Mesuré** | Or par minute et niveau par or : médianes et moyennes de 21 984 parties d'ADC, surtout Maître et plus, patchs 16.13 à 16.18 ; sbires tués, transformation de la Manamune et minute de la quête |
| **Supposé** | Objets des cibles, temps passé à attaquer, précision, contrôles subis, attaques par sbire (cumuls de Yun Tal), menaces et boucliers |

Ce n'est ni un winrate ni une prédiction de winrate. Un * marque un objet dont un effet de dégâts n'est pas calculé.

## Avant et après l'audit

|  | Gagnant avant | Avance avant | Le même, recalculé | Gagnant après | Avance après | Meilleur sans Yun Tal, Dominik ni Déluge |
|---|---|---|---|---|---|---|
| **Kai'Sa** | Yun Tal + Dominik + Percepteur | +20 % | +18 % | Yun Tal + Dominik + Percepteur (lames) | +18 % | Guinsoo + Terminus + Kraken, −5 % |
| **Kog'Maw** | Aube et crépuscule + Fleur de crypte + Flamme-ombre | +34 % | +33 % | Aube et crépuscule + Fleur de crypte + Flamme-ombre (lames) | +33 % | Aube et crépuscule + Nashor + Bâton du vide, +28 % |
| **Jinx** | Hexoptique + Yun Tal + Dominik | +34 % | +31 % | Yun Tal + Dominik + Percepteur (lames) | +33 % | Hexoptique + Rappel mortel + Percepteur, +11 % |
| **Xayah** | Yun Tal + Dominik + Percepteur | +34 % | +33 % | Yun Tal + Dominik + Percepteur (lames) | +33 % | Hexoptique + Lame d'infini + Rappel mortel, +5 % |
| **Vayne** | Yun Tal + Dominik + Arc axiomatique | +47 % | +36 % | Dominik + Percepteur + Cyclosabre voltaïque (lames) | +42 % | Percepteur + Rancune de Serylda + Cyclosabre voltaïque, +23 % |
| **Ezreal** | Hexoptique + Yun Tal + Dominik | +50 % | +52 % | Hexoptique + Yun Tal + Dominik (lames) | +52 % | Muramana + Rappel mortel + Faux spectrale, +28 % |

Avance : vitesse pour tuer face au build le plus joué, au même or et avec ses meilleures runes. Une avance négative dans la dernière colonne : sans les trois favoris, rien ne bat le plus joué équipé de Déluge de lames.

Ce que perd le meilleur build quand on retire un favori et qu'on le remplace au mieux :

|  | Yun Tal | Dominik | Déluge de lames | Combinaisons d'hypothèses qui rendent le plus joué meilleur |
|---|---|---|---|---|
| **Kai'Sa** | 6 % | 4 % | 6 % | 4 sur 32 |
| **Kog'Maw** | 0 % | 0 % | 3 % | 0 sur 32 |
| **Jinx** | 3 % | 7 % | 6 % | 0 sur 32 |
| **Xayah** | 6 % | 7 % | 8 % | 1 sur 32 |
| **Vayne** | 0 % | 3 % | 7 % | 0 sur 32 |
| **Ezreal** | 6 % | 7 % | 5 % | 0 sur 32 |

Dans les 78 couples champion et situation, Yun Tal est dans le meilleur build 47 fois et Dominik 48 fois.

# Kai'Sa

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Yun Tal + Dominik + Percepteur | Jambières | Arc de Doran | — | lames | 100 % |
| 2 | Hexoptique + Yun Tal + Dominik | Jambières | Arc de Doran | Dague | lames | 99 % |
| 3 | Yun Tal + Dominik + Faux spectrale | Jambières | Arc de Doran | — | lames | 98 % |
| 4 | Yun Tal + Dominik + Kraken | Jambières | Arc de Doran | — | lames | 97 % |
| 5 | Yun Tal + Dominik + Glaive d'ombre * | Jambières | Arc de Doran | Dague | lames | 97 % |
| Le plus joué | Kraken + Guinsoo + Terminus | Jambières | Arc de Doran | Épée longue | lames | 84 % |

Avance du premier sur le plus joué : +18 % (avant l'audit : +20 %).

Contrôle : 37 251 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 1 % au pire, pour 15 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Dominik + Kraken + Percepteur | lames | 94 % |
| Dominik | Hexoptique + Lame d'infini + Yun Tal | lames | 96 % |
| Yun Tal ni Dominik | Hexoptique + Lame d'infini + Rappel mortel | lames | 87 % |
| Déluge de lames | Yun Tal + Dominik + Percepteur | attaque soutenue | 94 % |
| aucun des trois | Guinsoo + Terminus + Kraken | attaque soutenue | 80 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Percepteur → Yun Tal → Jambières → Dominik | Arc de Doran | +6 % |
| Kraken → Yun Tal → Jambières → Dominik | Arc de Doran | +4 % |
| Dominik → Yun Tal → Jambières → Guinsoo | Arc de Doran | +3 % |
| Kraken → Guinsoo → Jambières → Terminus | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Percepteur → Yun Tal → Jambières → Dominik → Lame d'infini → Cyclosabre voltaïque | +1 % | +1 % | +19 % | +12 % | +2 % | +10 % | +17 % | +23 % | +61 % |
| Kraken → Yun Tal → Jambières → Dominik → Lame d'infini → Percepteur | +0 % | +0 % | +18 % | +6 % | +0 % | +8 % | +14 % | +15 % | +45 % |
| Dominik → Yun Tal → Jambières → Guinsoo → Lame d'infini → Percepteur | +3 % | −3 % | −13 % | −0 % | −0 % | +12 % | +9 % | +11 % | +35 % |

Avance cumulée selon le rythme d'acquisition des cumuls (Yun Tal : 1, 1,5 ou 2 attaques par sbire tué, hypothèse) :

| Ordre d'achat | lent | moyen | rapide | déjà faits |
|---|---|---|---|---|
| Percepteur → Yun Tal → Jambières → Dominik | +6 % | +6 % | +7 % | +9 % |
| Kraken → Yun Tal → Jambières → Dominik | +4 % | +4 % | +5 % | +9 % |
| Dominik → Yun Tal → Jambières → Guinsoo | +2 % | +3 % | +4 % | +5 % |

## Évolutions de Kai'Sa

Or total à partir duquel l'évolution est acquise et le reste, composants compris.

| Ordre d'achat | Départ | Q | E |
|---|---|---|---|
| Percepteur → Yun Tal → Jambières → Dominik | Arc de Doran | 5750 or, niv. 9, 14e min | 7600 or, niv. 10, 17e min |
| Percepteur → Yun Tal → Jambières → Dominik | Lame de Doran | 5750 or, niv. 9, 14e min | 15950 or, niv. 16, 32e min |
| Kraken → Yun Tal → Jambières → Dominik | Arc de Doran | 5750 or, niv. 9, 14e min | 6500 or, niv. 9, 15e min |
| Kraken → Yun Tal → Jambières → Dominik | Lame de Doran | 5750 or, niv. 9, 14e min | 6750 or, niv. 10, 15e min |
| Dominik → Yun Tal → Jambières → Guinsoo | Arc de Doran | 6050 or, niv. 9, 14e min | 7900 or, niv. 11, 17e min |
| Dominik → Yun Tal → Jambières → Guinsoo | Lame de Doran | 6050 or, niv. 9, 14e min | 8150 or, niv. 11, 18e min |
| Kraken → Guinsoo → Jambières → Terminus | Arc de Doran | 6600 or, niv. 10, 15e min | 6750 or, niv. 10, 15e min |
| Kraken → Guinsoo → Jambières → Terminus | Lame de Doran | 6500 or, niv. 9, 15e min | 7600 or, niv. 10, 17e min |

Seuils théoriques par pas de 25 or, avec l’objet de départ conservé et six cases. Ces achats isolent les évolutions et ne constituent pas des builds conseillés.

| Évolution | Départ | Or | Achats |
|---|---|---|---|
| Q | Arc de Doran | 3375 or, niv. 6, 9e min | Arc de Doran + Épée longue + Épée longue + Pioche + BF Glaive |
| Q | Lame de Doran | 3100 or, niv. 6, 8e min | Lame de Doran + BF Glaive + BF Glaive |
| E | Arc de Doran | 2800 or, niv. 6, 7e min | Arc de Doran + Dague + Dague + Fronde de l'éclaireur + Fronde de l'éclaireur + Fronde de l'éclaireur |
| E | Lame de Doran | 3500 or, niv. 7, 9e min | Lame de Doran + Fronde de l'éclaireur + Fronde de l'éclaireur + Fronde de l'éclaireur + Fronde de l'éclaireur + Fronde de l'éclaireur |
| Q et E | Arc de Doran | 5300 or, niv. 8, 13e min | Arc de Doran + Hache d'Âtrinsèque + Hache d'Âtrinsèque + Hache d'Âtrinsèque + Hache d'Âtrinsèque |
| Q et E | Lame de Doran | 5550 or, niv. 9, 13e min | Lame de Doran + Dague + Hache d'Âtrinsèque + Hache d'Âtrinsèque + Hache d'Âtrinsèque + Hache d'Âtrinsèque |

Chemins vers un vrai build, détours compris : 12 528 essayés. Un détour est un composant acheté pour l'évolution, réutilisé ou revendu à 70 %.

| Objectif | Départ et ordre | Détour | Q | E | Perdu à la revente | Puissance cumulée |
|---|---|---|---|---|---|---|
| Q le plus tôt | Arc de Doran : Lame d'infini → Hexoptique → Jambières → Yun Tal | Épée longue + Épée longue avant Lame d'infini | 4000 or, 10e min | 11000 or, 23e min | 0 or | −3 % |
| E le plus tôt | Arc de Doran : Yun Tal → Jambières → Dominik → Briseur de bastion | Pioche avant Dominik | 6000 or, 14e min | 4750 or, 12e min | 0 or | −6 % |
| Q et E le plus tôt | Arc de Doran : Yun Tal → Jambières → Dominik → Briseur de bastion | Épée longue + Épée longue avant Jambières | 5750 or, 14e min | 5500 or, 13e min | 0 or | −6 % |
| Puissance cumulée | Arc de Doran : Yun Tal → Dominik → Jambières → Briseur de bastion | Épée longue + Épée longue avant Yun Tal | 4750 or, 12e min | 8000 or, 18e min | 0 or | +0 % |
| Compromis | Arc de Doran : Yun Tal → Hexoptique → Jambières → Lame d'infini | Épée longue + Épée longue avant Yun Tal | 6250 or, 14e min | 7500 or, 17e min | 0 or | −1 % |

Compromis : les deux évolutions au plus tôt, en gardant 97 % de la meilleure puissance cumulée. L'or est compté par pas de 250.

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Hexoptique + Yun Tal + Percepteur | lames | +41 % | +6 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Hexoptique + Yun Tal + Percepteur | lames | +54 % | +6 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Guinsoo + Terminus | lames | +20 % | +6 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Guinsoo + Terminus | tempo | +9 % | +9 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Guinsoo + Terminus | tempo | +13 % | +17 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Guinsoo + Terminus | tempo | +10 % | +10 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Dominik + Ouragan de Runaan * + Lame du roi déchu | attaque soutenue | +43 % | +40 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Hexoptique + Yun Tal + Dominik | tempo | +21 % | +20 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Yun Tal + Rappel mortel + Percepteur | lames | +40 % | +3 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Dominik + Faux spectrale + Percepteur | lames | +59 % | +32 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Yun Tal + Dominik + Cyclosabre voltaïque | tempo | +22 % | +19 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Lame d'infini + Dominik + Crochet de serpent | lames | +31 % | +6 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Yun Tal + Dominik + Kraken | tempo | +25 % | +22 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 56 % | 56 % | sans menace | 1755 | — | 98 % |
| Burst 2 s | plus joué | 33 % | 33 % | sans menace | 1776 | — | 100 % |
| Burst 3 s | meilleur | 100 % | 100 % | sans menace | 1856 | — | 100 % |
| Burst 3 s | plus joué | 100 % | 100 % | sans menace | 1857 | — | 100 % |
| Combat 5 s | meilleur | 100 % | 0 % | sans menace | 2983 | — | 68 % |
| Combat 5 s | plus joué | 100 % | 0 % | sans menace | 2583 | — | 72 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 4827 | — | 63 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 4480 | — | 65 % |
| Combat 12 s | meilleur | 100 % | 8 % | sans menace | 6997 | — | 69 % |
| Combat 12 s | plus joué | 100 % | 0 % | sans menace | 6193 | — | 69 % |
| Combat 15 s | meilleur | 100 % | 100 % | sans menace | 7700 | — | 70 % |
| Combat 15 s | plus joué | 100 % | 79 % | sans menace | 7622 | — | 69 % |
| Groupe serré | meilleur | 100 % | 0 % | sans menace | 6938 | 3733 | 69 % |
| Groupe serré | plus joué | 100 % | 0 % | sans menace | 4767 | 462 | 68 % |
| Frontline | meilleur | 100 % | 91 % | sans menace | 6028 | — | 81 % |
| Frontline | plus joué | 100 % | 25 % | sans menace | 5693 | — | 75 % |
| Assassin | meilleur | 100 % | 100 % | 100 %, fini en 2,9 s | 1855 | — | 80 % |
| Assassin | plus joué | 99 % | 99 % | 100 %, fini en 3,5 s | 1855 | — | 68 % |
| Cible mobile | meilleur | 55 % | 55 % | sans menace | 2593 | — | 47 % |
| Cible mobile | plus joué | 3 % | 3 % | sans menace | 1987 | — | 52 % |
| Combat haché | meilleur | 99 % | 9 % | sans menace | 3776 | — | 36 % |
| Combat haché | plus joué | 95 % | 2 % | sans menace | 3427 | — | 41 % |
| Support engage | meilleur | 2 % | 2 % | sans menace | 2175 | — | 94 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 1687 | — | 98 % |
| Support protecteur | meilleur | 100 % | 39 % | 39 %, fini en 9,6 s | 5606 | — | 79 % |
| Support protecteur | plus joué | 100 % | 2 % | 2 %, fini en 9,4 s | 5077 | — | 76 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 1,5 s | 2,1 s | 3,2 s | 46 % | 86 % | 100 % | 100 % | 95 % | 85 % |
| Yun Tal + Kraken + Dominik | 1,4 s | 2,3 s | 3,4 s | 38 % | 80 % | 99 % | 100 % | 94 % | 80 % |
| Yun Tal + Guinsoo + Dominik | 1,6 s | 2,5 s | 3,7 s | 25 % | 73 % | 99 % | 100 % | 91 % | 69 % |
| Kraken + Guinsoo + Terminus | 2,1 s | 2,7 s | 3,9 s | 8 % | 64 % | 99 % | 100 % | 89 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 3,4 s | 4,4 s | 6,0 s | 0 % | 3 % | 71 % | 99 % | 67 % | 87 % |
| Yun Tal + Kraken + Dominik | 3,5 s | 4,6 s | 6,1 s | 0 % | 2 % | 65 % | 99 % | 65 % | 79 % |
| Yun Tal + Guinsoo + Dominik | 3,7 s | 4,7 s | 6,2 s | 0 % | 0 % | 61 % | 99 % | 64 % | 73 % |
| Kraken + Guinsoo + Terminus | 4,1 s | 5,0 s | 6,7 s | 0 % | 0 % | 49 % | 99 % | 58 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 5,3 s | 6,2 s | 8,4 s | 0 % | 0 % | 4 % | 85 % | 42 % | 72 % |
| Yun Tal + Kraken + Dominik | 5,1 s | 6,1 s | 8,5 s | 0 % | 0 % | 8 % | 86 % | 43 % | 73 % |
| Yun Tal + Guinsoo + Dominik | 5,0 s | 6,2 s | 8,1 s | 0 % | 0 % | 10 % | 89 % | 43 % | 76 % |
| Kraken + Guinsoo + Terminus | 5,8 s | 6,8 s | 8,8 s | 0 % | 0 % | 0 % | 79 % | 36 % | — |

## Meilleurs compromis

39 builds gardent au moins 90 % de la meilleure vitesse ; 8 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Hexoptique + Yun Tal + Dominik, Jambières | 99 % | 2131 | 2081 |
| Vitesse contre un tank | Yun Tal + Dominik + Faux spectrale, Jambières | 98 % | +9 % | — |
| Survie physique | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 3115 | 3115 |
| Survie magique | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 2643 | 2643 |
| Vitesse de déplacement | Yun Tal + Dominik + Kraken, Jambières | 97 % | 395 | 380 |
| Portée | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 525 | 525 |
| Soins par seconde | Yun Tal + Dominik + Pistolame Hextech, Jambières | 93 % | 50/s | 8/s |
| Évolutions | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 2 | 2 |
| Vitesse en conditions difficiles | Yun Tal + Dominik + Percepteur, Jambières | 100 % | +0 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Guinsoo + Terminus + Kraken) |
|---|---|---|
| Réglage normal | +21 % | +27 % |
| Cumuls pleins dès l'achat (avant l'audit) | +21 % | +27 % |
| Yun Tal et Muramana à zéro | +9 % | +15 % |
| Dominik sans bonus de PV | +16 % | +22 % |
| Cible mobile | +22 % | +25 % |
| Combat de 3 s | +38 % | +55 % |
| Dégâts reçus | +21 % | +27 % |
| Bonus en % additionnés | +21 % | +27 % |
| 0,35 s perdue par compétence à viser | +24 % | +29 % |
| Même pause après chaque attaque | +23 % | +26 % |
| Q seul | +23 % | +28 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 7 %, Dominik 4 %, Déluge de lames 7 %.

Retirer Yun Tal et Dominik ensemble coûte 15 %, 3 % de plus que séparément, donc ils se remplacent l'un l'autre. Retirer les trois coûte 25 %, 2 % de plus que séparément, donc ils se remplacent l'un l'autre.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Yun Tal et Muramana à zéro » et « Dominik sans bonus de PV » (−6 %).

- Face au plus joué, le classement s'inverse avec : Yun Tal et Muramana à zéro + Dominik sans bonus de PV (−1 %). 4 cas sur 32.
- Face au meilleur sans les trois, le classement s'inverse avec : Yun Tal et Muramana à zéro + Dominik sans bonus de PV + Dégâts reçus (−20 %). 2 cas sur 32.

Effet du patch 16.24 sur la vitesse : −0,7 % pour le plus rapide, −0,5 % pour le plus joué.

# Kog'Maw

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Aube et crépuscule + Fleur de crypte + Flamme-ombre | Sorcier | Arc de Doran | — | lames | 100 % |
| 2 | Bâton du vide + Pistolame Hextech + Flamme-ombre | Sorcier | Arc de Doran | — | lames | 100 % |
| 3 | Aube et crépuscule + Nashor + Fleur de crypte | Sorcier | Arc de Doran | Épée longue | lames | 100 % |
| 4 | Aube et crépuscule + Nashor + Flamme-ombre | Sorcier | Arc de Doran | — | lames | 100 % |
| 5 | Aube et crépuscule + Nashor + Bâton du vide | Sorcier | Arc de Doran | Épée longue | lames | 100 % |
| Le plus joué | Guinsoo + Tremblelame navori + Terminus | Jambières | Arc de Doran | Dague + Tome d'amplification | lames | 75 % |

Avance du premier sur le plus joué : +33 % (avant l'audit : +34 %).

Contrôle : 55 372 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 1 % au pire, pour 15 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Aube et crépuscule + Fleur de crypte + Flamme-ombre | lames | 100 % |
| Dominik | Aube et crépuscule + Fleur de crypte + Flamme-ombre | lames | 100 % |
| Yun Tal ni Dominik | Aube et crépuscule + Fleur de crypte + Flamme-ombre | lames | 100 % |
| Déluge de lames | Aube et crépuscule + Nashor + Bâton du vide | attaque soutenue | 97 % |
| aucun des trois | Aube et crépuscule + Nashor + Bâton du vide | attaque soutenue | 97 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Fléau de liche → Bâton du vide → Sorcier → Flamme-ombre | Arc de Doran | +6 % |
| Aube et crépuscule → Flamme-ombre → Sorcier → Fleur de crypte | Arc de Doran | +3 % |
| Nashor → Aube et crépuscule → Sorcier → Flamme-ombre | Arc de Doran | +4 % |
| Terminus → Guinsoo → Jambières → Tremblelame navori | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Fléau de liche → Bâton du vide → Sorcier → Flamme-ombre → Coiffe de Rabadon → Pistolame Hextech | −5 % | +33 % | +14 % | +2 % | +5 % | +16 % | +25 % | +29 % | +54 % |
| Aube et crépuscule → Flamme-ombre → Sorcier → Fleur de crypte → Coiffe de Rabadon → Pistolame Hextech | −5 % | −6 % | +14 % | +0 % | +5 % | +20 % | +36 % | +26 % | +53 % |
| Nashor → Aube et crépuscule → Sorcier → Flamme-ombre → Coiffe de Rabadon → Bâton du vide | −2 % | +21 % | −0 % | −0 % | +9 % | +22 % | +37 % | +31 % | +48 % |

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Fléau de liche + Pistolame Hextech + Flamme-ombre | lames | +57 % | +27 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Fléau de liche + Pistolame Hextech + Flamme-ombre | lames | +59 % | +27 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Aube et crépuscule + Nashor + Fleur de crypte | attaque soutenue | +30 % | +11 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Guinsoo + Terminus | tempo | +21 % | +30 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Guinsoo + Terminus + Tremblelame navori | tempo | +8 % | +58 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Guinsoo + Terminus + Tremblelame navori | tempo | +8 % | +87 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Ouragan de Runaan * + Guinsoo + Terminus | tempo | +38 % | +30 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Nashor + Guinsoo + Terminus | tempo | +17 % | +70 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Aube et crépuscule + Nashor + Pistolame Hextech | lames | +106 % | +19 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Aube et crépuscule + Bâton du vide + Flamme-ombre | lames | +40 % | +10 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Coiffe de Rabadon + Fléau de liche + Nashor | tempo | +6 % | +12 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Bâton du vide + Flamme-ombre + Écho de Luden | lames | +65 % | +29 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Aube et crépuscule + Nashor + Guinsoo | attaque soutenue | +15 % | +57 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 93 % | 93 % | sans menace | 1842 | — | 71 % |
| Burst 2 s | plus joué | 35 % | 35 % | sans menace | 1676 | — | 77 % |
| Burst 3 s | meilleur | 99 % | 99 % | sans menace | 1855 | — | 72 % |
| Burst 3 s | plus joué | 100 % | 100 % | sans menace | 1857 | — | 88 % |
| Combat 5 s | meilleur | 100 % | 0 % | sans menace | 3822 | — | 62 % |
| Combat 5 s | plus joué | 100 % | 0 % | sans menace | 3459 | — | 64 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 5976 | — | 68 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 5100 | — | 72 % |
| Combat 12 s | meilleur | 100 % | 79 % | sans menace | 7600 | — | 68 % |
| Combat 12 s | plus joué | 100 % | 44 % | sans menace | 7383 | — | 73 % |
| Combat 15 s | meilleur | 100 % | 100 % | sans menace | 7700 | — | 69 % |
| Combat 15 s | plus joué | 100 % | 100 % | sans menace | 7699 | — | 74 % |
| Groupe serré | meilleur | 100 % | 31 % | sans menace | 7278 | 2401 | 68 % |
| Groupe serré | plus joué | 100 % | 0 % | sans menace | 5766 | 617 | 67 % |
| Frontline | meilleur | 100 % | 100 % | sans menace | 6057 | — | 79 % |
| Frontline | plus joué | 100 % | 100 % | sans menace | 6057 | — | 80 % |
| Assassin | meilleur | 100 % | 100 % | 100 %, fini en 1,9 s | 1857 | — | 61 % |
| Assassin | plus joué | 100 % | 100 % | 100 %, fini en 3,4 s | 1857 | — | 64 % |
| Cible mobile | meilleur | 85 % | 85 % | sans menace | 2756 | — | 55 % |
| Cible mobile | plus joué | 38 % | 38 % | sans menace | 2463 | — | 47 % |
| Combat haché | meilleur | 99 % | 22 % | sans menace | 4088 | — | 36 % |
| Combat haché | plus joué | 100 % | 14 % | sans menace | 3934 | — | 37 % |
| Support engage | meilleur | 64 % | 64 % | sans menace | 2701 | — | 83 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 2164 | — | 77 % |
| Support protecteur | meilleur | 100 % | 79 % | 100 %, fini en 8,3 s | 5766 | — | 81 % |
| Support protecteur | plus joué | 100 % | 75 % | 75 %, fini en 8,6 s | 5773 | — | 75 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Aube et crépuscule + Fleur de crypte + Flamme-ombre | 1,4 s | 1,9 s | 3,2 s | 51 % | 86 % | 100 % | 100 % | 95 % | 86 % |
| Aube et crépuscule + Nashor + Flamme-ombre | 1,1 s | 1,7 s | 2,9 s | 63 % | 92 % | 100 % | 100 % | 97 % | 95 % |
| Guinsoo + Tremblelame navori + Terminus | 2,0 s | 2,6 s | 3,8 s | 11 % | 65 % | 99 % | 100 % | 90 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Aube et crépuscule + Fleur de crypte + Flamme-ombre | 2,6 s | 3,2 s | 4,9 s | 2 % | 42 % | 91 % | 100 % | 81 % | 89 % |
| Aube et crépuscule + Nashor + Flamme-ombre | 2,7 s | 3,1 s | 4,8 s | 1 % | 48 % | 92 % | 100 % | 82 % | 93 % |
| Guinsoo + Tremblelame navori + Terminus | 3,5 s | 4,2 s | 5,7 s | 0 % | 3 % | 78 % | 100 % | 71 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Aube et crépuscule + Fleur de crypte + Flamme-ombre | 3,0 s | 4,3 s | 6,2 s | 0 % | 11 % | 69 % | 98 % | 68 % | 82 % |
| Aube et crépuscule + Nashor + Flamme-ombre | 2,9 s | 4,2 s | 6,0 s | 0 % | 13 % | 65 % | 99 % | 69 % | 84 % |
| Guinsoo + Tremblelame navori + Terminus | 4,0 s | 5,1 s | 6,8 s | 0 % | 0 % | 43 % | 97 % | 58 % | — |

## Meilleurs compromis

61 builds gardent au moins 90 % de la meilleure vitesse ; 36 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Aube et crépuscule + Fleur de crypte + Flamme-ombre, Sorcier | 100 % | 2813 | 2813 |
| Vitesse contre un tank | Aube et crépuscule + Nashor + Bâton du vide, Sorcier | 100 % | +7 % | — |
| Survie physique | Aube et crépuscule + Flamme-ombre + Malédiction du sanguinaire, Sorcier | 93 % | 4291 | 3600 |
| Survie magique | Aube et crépuscule + Flamme-ombre + Malédiction du sanguinaire, Sorcier | 93 % | 3603 | 3023 |
| Vitesse de déplacement | Fléau de liche + Bâton du vide + Flamme-ombre, Sorcier | 96 % | 397 | 375 |
| Portée | Aube et crépuscule + Fleur de crypte + Flamme-ombre, Sorcier | 100 % | 500 | 500 |
| Soins par seconde | Aube et crépuscule + Nashor + Pistolame Hextech, Jambières | 93 % | 76/s | 10/s |
| Vitesse en conditions difficiles | Aube et crépuscule + Nashor + Fleur de crypte, Sorcier | 100 % | +2 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Aube et crépuscule + Nashor + Bâton du vide) |
|---|---|---|
| Réglage normal | +38 % | +6 % |
| Cumuls pleins dès l'achat (avant l'audit) | +38 % | +6 % |
| Yun Tal et Muramana à zéro | +38 % | +6 % |
| Dominik sans bonus de PV | +38 % | +6 % |
| Cible mobile | +38 % | +2 % |
| Combat de 3 s | +50 % | +4 % |
| Dégâts reçus | +38 % | +6 % |
| Bonus en % additionnés | +38 % | +6 % |
| 0,35 s perdue par compétence à viser | +6 % | +4 % |
| Même pause après chaque attaque | +48 % | +13 % |
| W seul | −36 % | −24 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 0 %, Dominik 0 %, Déluge de lames 4 %.

Retirer Yun Tal et Dominik ensemble coûte 0 %, à peu près autant que séparément. Retirer les trois coûte 4 %, à peu près autant que séparément.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Combat de 3 s » et « Dégâts reçus » (−6 %).

- Face au plus joué, aucune des 32 combinaisons n'inverse le classement.
- Face au meilleur sans les trois, aucune des 32 combinaisons n'inverse le classement.

Effet du patch 16.24 sur la vitesse : +0,0 % pour le plus rapide, +0,0 % pour le plus joué.

# Jinx

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Yun Tal + Dominik + Percepteur | Jambières | Arc de Doran | — | lames | 100 % |
| 2 | Hexoptique + Yun Tal + Dominik | Jambières | Arc de Doran | Dague | lames | 98 % |
| 3 | Hexoptique + Dominik + Percepteur | Jambières | Arc de Doran | Dague | lames | 97 % |
| 4 | Yun Tal + Dominik + Cyclosabre voltaïque | Jambières | Arc de Doran | — | lames | 97 % |
| 5 | Dominik + Percepteur + Cyclosabre voltaïque | Jambières | Arc de Doran | — | lames | 95 % |
| Le plus joué | Hexoptique + Ouragan de Runaan * + Lame d'infini | Jambières | Arc de Doran | Épée longue | lames | 75 % |

Avance du premier sur le plus joué : +33 % (avant l'audit : +34 %).

Contrôle : 13 742 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 8 % au pire, pour 15 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Hexoptique + Dominik + Percepteur | lames | 97 % |
| Dominik | Yun Tal + Rappel mortel + Percepteur | lames | 93 % |
| Yun Tal ni Dominik | Hexoptique + Lame d'infini + Rappel mortel | lames | 91 % |
| Déluge de lames | Yun Tal + Dominik + Percepteur | attaque soutenue | 94 % |
| aucun des trois | Hexoptique + Rappel mortel + Percepteur | attaque soutenue | 83 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Hexoptique → Dominik → Jambières → Percepteur | Arc de Doran | +3 % |
| Percepteur → Dominik → Jambières → Yun Tal | Arc de Doran | +1 % |
| Hexoptique → Lame d'infini → Jambières → Ouragan de Runaan * | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Hexoptique → Dominik → Jambières → Percepteur → Lame d'infini → Cyclosabre voltaïque | +0 % | +0 % | −2 % | −4 % | +2 % | +15 % | +25 % | +12 % | +20 % |
| Percepteur → Dominik → Jambières → Yun Tal → Lame d'infini → Lame du roi déchu | −2 % | −13 % | −0 % | −1 % | +1 % | +17 % | +18 % | +17 % | +20 % |

Avance cumulée selon le rythme d'acquisition des cumuls (Yun Tal : 1, 1,5 ou 2 attaques par sbire tué, hypothèse) :

| Ordre d'achat | lent | moyen | rapide | déjà faits |
|---|---|---|---|---|
| Hexoptique → Dominik → Jambières → Percepteur | +3 % | +3 % | +3 % | +3 % |
| Percepteur → Dominik → Jambières → Yun Tal | +1 % | +1 % | +1 % | +2 % |

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Hexoptique + Lame d'infini + Yun Tal | lames | +27 % | +15 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Hexoptique + Lame d'infini + Yun Tal | lames | +32 % | +17 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Faux spectrale | tempo | +33 % | +13 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Percepteur | tempo | +34 % | +6 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Percepteur | tempo | +37 % | +8 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Percepteur | tempo | +44 % | +11 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Yun Tal + Dominik + Ouragan de Runaan * | tempo | +12 % | +10 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Hexoptique + Yun Tal + Dominik | tempo | +60 % | +16 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Rappel mortel + Faux spectrale + Percepteur | lames | +49 % | +13 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Hexoptique + Yun Tal + Dominik | lames | +37 % | +13 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Hexoptique + Dominik + Percepteur | tempo | +30 % | +4 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Yun Tal + Dominik + Faux spectrale | lames | +62 % | +2 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Hexoptique + Yun Tal + Dominik | tempo | +40 % | +14 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 61 % | 61 % | sans menace | 1779 | — | 100 % |
| Burst 2 s | plus joué | 18 % | 18 % | sans menace | 1544 | — | 86 % |
| Burst 3 s | meilleur | 100 % | 100 % | sans menace | 1856 | — | 100 % |
| Burst 3 s | plus joué | 94 % | 94 % | sans menace | 1851 | — | 100 % |
| Combat 5 s | meilleur | 99 % | 0 % | sans menace | 2843 | — | 65 % |
| Combat 5 s | plus joué | 98 % | 0 % | sans menace | 2436 | — | 67 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 4500 | — | 69 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 3620 | — | 71 % |
| Combat 12 s | meilleur | 100 % | 2 % | sans menace | 6475 | — | 70 % |
| Combat 12 s | plus joué | 100 % | 0 % | sans menace | 5003 | — | 71 % |
| Combat 15 s | meilleur | 100 % | 85 % | sans menace | 7633 | — | 70 % |
| Combat 15 s | plus joué | 100 % | 0 % | sans menace | 6142 | — | 71 % |
| Groupe serré | meilleur | 100 % | 30 % | sans menace | 7315 | 4713 | 80 % |
| Groupe serré | plus joué | 100 % | 5 % | sans menace | 6769 | 4392 | 79 % |
| Frontline | meilleur | 100 % | 78 % | sans menace | 5989 | — | 78 % |
| Frontline | plus joué | 100 % | 0 % | sans menace | 4132 | — | 85 % |
| Assassin | meilleur | 98 % | 98 % | 100 %, fini en 3,2 s | 1851 | — | 62 % |
| Assassin | plus joué | 98 % | 98 % | 100 %, fini en 3,8 s | 1851 | — | 61 % |
| Cible mobile | meilleur | 26 % | 26 % | sans menace | 2355 | — | 48 % |
| Cible mobile | plus joué | 1 % | 1 % | sans menace | 1834 | — | 48 % |
| Combat haché | meilleur | 92 % | 0 % | sans menace | 3195 | — | 45 % |
| Combat haché | plus joué | 59 % | 0 % | sans menace | 2767 | — | 45 % |
| Support engage | meilleur | 0 % | 0 % | sans menace | 2030 | — | 81 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 1329 | — | 77 % |
| Support protecteur | meilleur | 100 % | 12 % | 12 %, fini en 9,8 s | 5343 | — | 77 % |
| Support protecteur | plus joué | 100 % | 0 % | 0 %, fini en 9,4 s | 3923 | — | 76 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 1,9 s | 2,6 s | 4,5 s | 22 % | 61 % | 97 % | 100 % | 89 % | 81 % |
| Hexoptique + Ouragan de Runaan * + Lame d'infini | 2,3 s | 3,2 s | 4,5 s | 5 % | 44 % | 95 % | 100 % | 84 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 3,6 s | 4,5 s | 6,4 s | 0 % | 1 % | 65 % | 98 % | 64 % | 100 % |
| Hexoptique + Ouragan de Runaan * + Lame d'infini | 4,9 s | 6,6 s | 8,8 s | 0 % | 0 % | 14 % | 80 % | 42 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 4,9 s | 6,5 s | 8,7 s | 0 % | 0 % | 16 % | 81 % | 42 % | 100 % |
| Hexoptique + Ouragan de Runaan * + Lame d'infini | 7,5 s | 9,4 s | 12,4 s | 0 % | 0 % | 0 % | 16 % | 12 % | — |

## Meilleurs compromis

36 builds gardent au moins 90 % de la meilleure vitesse ; 13 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Hexoptique + Yun Tal + Dominik, Jambières | 98 % | 1784 | 1470 |
| Vitesse contre un tank | Yun Tal + Dominik + Percepteur, Jambières | 100 % | +0 % | — |
| Survie physique | Yun Tal + Dominik + Arc axiomatique, Jambières | 90 % | 3276 | 3138 |
| Survie magique | Yun Tal + Dominik + Arc axiomatique, Jambières | 90 % | 2763 | 2647 |
| Vitesse de déplacement | Yun Tal + Dominik + Kraken, Jambières | 95 % | 385 | 370 |
| Portée | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 525 | 525 |
| Soins par seconde | Hexoptique + Dominik + Lame du roi déchu, Jambières | 90 % | 53/s | 7/s |
| Vitesse en conditions difficiles | Yun Tal + Dominik + Faux spectrale, Jambières | 94 % | +2 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Hexoptique + Rappel mortel + Percepteur) |
|---|---|---|
| Réglage normal | +32 % | +20 % |
| Cumuls pleins dès l'achat (avant l'audit) | +32 % | +20 % |
| Yun Tal et Muramana à zéro | +18 % | +8 % |
| Dominik sans bonus de PV | +23 % | +12 % |
| Cible mobile | +31 % | +18 % |
| Combat de 3 s | +35 % | +45 % |
| Dégâts reçus | +67 % | +54 % |
| Bonus en % additionnés | +32 % | +20 % |
| 0,35 s perdue par compétence à viser | +27 % | +21 % |
| Même pause après chaque attaque | +32 % | +14 % |
| Mitrailleuse seule | +27 % | +23 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 3 %, Dominik 7 %, Déluge de lames 6 %.

Retirer Yun Tal et Dominik ensemble coûte 10 %, à peu près autant que séparément. Retirer les trois coûte 20 %, 3 % de plus que séparément, donc ils se remplacent l'un l'autre.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Cible mobile » et « Combat de 3 s » (−2 %).

- Face au plus joué, aucune des 32 combinaisons n'inverse le classement.
- Face au meilleur sans les trois, le classement s'inverse avec : Yun Tal et Muramana à zéro + Dominik sans bonus de PV (−4 %). 3 cas sur 32.

Effet du patch 16.24 sur la vitesse : +0,0 % pour le plus rapide, +0,0 % pour le plus joué.

# Xayah

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Yun Tal + Dominik + Percepteur | Jambières | Arc de Doran | — | lames | 100 % |
| 2 | Hexoptique + Yun Tal + Dominik | Jambières | Arc de Doran | Dague | lames | 99 % |
| 3 | Hexoptique + Dominik + Percepteur | Jambières | Arc de Doran | Dague | lames | 94 % |
| 4 | Hexoptique + Lame d'infini + Yun Tal | Jambières | Arc de Doran | — | lames | 93 % |
| 5 | Yun Tal + Rappel mortel + Percepteur | Jambières | Arc de Doran | Épée longue | lames | 90 % |
| Le plus joué | Yun Tal + Tremblelame navori + Lame d'infini | Jambières | Arc de Doran | — | lames | 75 % |

Avance du premier sur le plus joué : +33 % (avant l'audit : +34 %).

Contrôle : 6 882 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 7 % au pire, pour 15 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Hexoptique + Dominik + Percepteur | lames | 94 % |
| Dominik | Hexoptique + Lame d'infini + Yun Tal | lames | 93 % |
| Yun Tal ni Dominik | Hexoptique + Lame d'infini + Rappel mortel | lames | 88 % |
| Déluge de lames | Yun Tal + Dominik + Percepteur | attaque soutenue | 92 % |
| aucun des trois | Hexoptique + Lame d'infini + Rappel mortel | attaque soutenue | 79 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Hexoptique → Dominik → Jambières → Percepteur | Arc de Doran | +13 % |
| Percepteur → Dominik → Jambières → Yun Tal | Arc de Doran | +10 % |
| Yun Tal → Lame d'infini → Jambières → Tremblelame navori | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Hexoptique → Dominik → Jambières → Percepteur → Lame d'infini → Cyclosabre voltaïque | −9 % | +39 % | +8 % | −4 % | −2 % | +5 % | +18 % | +5 % | +15 % |
| Percepteur → Dominik → Jambières → Yun Tal → Lame d'infini → Cyclosabre voltaïque | −11 % | +13 % | +14 % | +2 % | −1 % | +8 % | +6 % | +4 % | +19 % |

Avance cumulée selon le rythme d'acquisition des cumuls (Yun Tal : 1, 1,5 ou 2 attaques par sbire tué, hypothèse) :

| Ordre d'achat | lent | moyen | rapide | déjà faits |
|---|---|---|---|---|
| Hexoptique → Dominik → Jambières → Percepteur | +16 % | +13 % | +11 % | +7 % |
| Percepteur → Dominik → Jambières → Yun Tal | +13 % | +10 % | +8 % | +6 % |

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Hexoptique + Dominik + Percepteur | lames | +56 % | +27 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Hexoptique + Dominik + Percepteur | lames | +56 % | +27 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Hexoptique + Lame d'infini + Yun Tal | lames | +10 % | +7 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Tremblelame navori | tempo | +11 % | +11 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Tremblelame navori | tempo | +19 % | +20 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Tremblelame navori | tempo | +14 % | +23 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Dominik + Ouragan de Runaan * + Lame du roi déchu | tempo | +46 % | +30 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Yun Tal + Dominik + Tremblelame navori | tempo | +24 % | +28 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Dominik + Percepteur + Cyclosabre voltaïque | lames | +53 % | +24 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Yun Tal + Dominik + Percepteur | attaque soutenue | +19 % | +11 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Yun Tal + Dominik + Tremblelame navori | tempo | +16 % | +8 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Yun Tal + Dominik + Percepteur | lames | +36 % | +0 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Yun Tal + Dominik + Tremblelame navori | tempo | +35 % | +37 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 99 % | 99 % | sans menace | 1855 | — | 100 % |
| Burst 2 s | plus joué | 95 % | 95 % | sans menace | 1848 | — | 100 % |
| Burst 3 s | meilleur | 100 % | 100 % | sans menace | 1857 | — | 100 % |
| Burst 3 s | plus joué | 100 % | 100 % | sans menace | 1857 | — | 100 % |
| Combat 5 s | meilleur | 100 % | 0 % | sans menace | 3641 | — | 76 % |
| Combat 5 s | plus joué | 100 % | 0 % | sans menace | 3504 | — | 76 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 4910 | — | 75 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 4664 | — | 75 % |
| Combat 12 s | meilleur | 100 % | 31 % | sans menace | 7192 | — | 75 % |
| Combat 12 s | plus joué | 100 % | 0 % | sans menace | 6098 | — | 65 % |
| Combat 15 s | meilleur | 100 % | 98 % | sans menace | 7691 | — | 76 % |
| Combat 15 s | plus joué | 100 % | 66 % | sans menace | 7546 | — | 75 % |
| Groupe serré | meilleur | 100 % | 0 % | sans menace | 6855 | 3602 | 76 % |
| Groupe serré | plus joué | 100 % | 0 % | sans menace | 4771 | 209 | 74 % |
| Frontline | meilleur | 100 % | 96 % | sans menace | 6047 | — | 86 % |
| Frontline | plus joué | 100 % | 42 % | sans menace | 5696 | — | 85 % |
| Assassin | meilleur | 99 % | 99 % | 100 %, fini en 2,1 s | 1855 | — | 84 % |
| Assassin | plus joué | 100 % | 100 % | 100 %, fini en 2,5 s | 1856 | — | 78 % |
| Cible mobile | meilleur | 46 % | 46 % | sans menace | 2495 | — | 56 % |
| Cible mobile | plus joué | 26 % | 26 % | sans menace | 2407 | — | 54 % |
| Combat haché | meilleur | 100 % | 48 % | sans menace | 4354 | — | 41 % |
| Combat haché | plus joué | 100 % | 40 % | sans menace | 4224 | — | 42 % |
| Support engage | meilleur | 61 % | 61 % | sans menace | 2669 | — | 99 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 2184 | — | 99 % |
| Support protecteur | meilleur | 100 % | 81 % | 81 %, fini en 8,9 s | 5776 | — | 85 % |
| Support protecteur | plus joué | 100 % | 12 % | 12 %, fini en 9,4 s | 5235 | — | 82 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 1,0 s | 1,5 s | 2,4 s | 78 % | 96 % | 100 % | 100 % | 98 % | 90 % |
| Yun Tal + Tremblelame navori + Lame d'infini | 1,2 s | 1,8 s | 3,0 s | 59 % | 91 % | 100 % | 100 % | 97 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 2,4 s | 3,4 s | 5,1 s | 2 % | 34 % | 89 % | 100 % | 80 % | 96 % |
| Yun Tal + Tremblelame navori + Lame d'infini | 3,5 s | 4,3 s | 6,2 s | 0 % | 3 % | 71 % | 99 % | 67 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Yun Tal + Dominik + Percepteur | 3,6 s | 5,3 s | 8,2 s | 0 % | 1 % | 43 % | 89 % | 55 % | 94 % |
| Yun Tal + Tremblelame navori + Lame d'infini | 4,8 s | 6,7 s | 9,2 s | 0 % | 0 % | 13 % | 74 % | 39 % | — |

## Meilleurs compromis

6 builds gardent au moins 90 % de la meilleure vitesse ; 2 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Hexoptique + Yun Tal + Dominik, Jambières | 99 % | 2616 | 2543 |
| Vitesse contre un tank | Hexoptique + Yun Tal + Dominik, Jambières | 99 % | +1 % | — |
| Survie physique | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 3192 | 3192 |
| Survie magique | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 2707 | 2707 |
| Vitesse de déplacement | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 375 | 375 |
| Portée | Yun Tal + Dominik + Percepteur, Jambières | 100 % | 525 | 525 |
| Soins par seconde | Hexoptique + Yun Tal + Dominik, Jambières | 99 % | 11/s | 10/s |
| Vitesse en conditions difficiles | Yun Tal + Dominik + Percepteur, Jambières | 100 % | +0 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Hexoptique + Lame d'infini + Rappel mortel) |
|---|---|---|
| Réglage normal | +28 % | +17 % |
| Cumuls pleins dès l'achat (avant l'audit) | +28 % | +17 % |
| Yun Tal et Muramana à zéro | +38 % | +3 % |
| Dominik sans bonus de PV | +15 % | +6 % |
| Cible mobile | +16 % | +29 % |
| Combat de 3 s | +31 % | +16 % |
| Dégâts reçus | +28 % | +17 % |
| Bonus en % additionnés | +28 % | +17 % |
| 0,35 s perdue par compétence à viser | +33 % | +22 % |
| Même pause après chaque attaque | +30 % | +4 % |
| W et E seuls | +39 % | +24 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 7 %, Dominik 8 %, Déluge de lames 9 %.

Retirer Yun Tal et Dominik ensemble coûte 14 %, à peu près autant que séparément. Retirer les trois coûte 27 %, 2 % de plus que séparément, donc ils se remplacent l'un l'autre.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Dominik sans bonus de PV » et « Combat de 3 s » (+5 %).

- Face au plus joué, le classement s'inverse avec : Dominik sans bonus de PV + Cible mobile + Dégâts reçus (−19 %). 1 cas sur 32.
- Face au meilleur sans les trois, le classement s'inverse avec : Yun Tal et Muramana à zéro + Dominik sans bonus de PV (−11 %). 8 cas sur 32.

Effet du patch 16.24 sur la vitesse : −3,0 % pour le plus rapide, −2,0 % pour le plus joué.

# Vayne

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Dominik + Percepteur + Cyclosabre voltaïque | Jambières | Arc de Doran | — | lames | 100 % |
| 2 | Dominik + Faux spectrale + Percepteur | Jambières | Arc de Doran | — | lames | 100 % |
| 3 | Dominik + Glaive d'ombre * + Percepteur | Jambières | Arc de Doran | Dague | lames | 99 % |
| 4 | Yun Tal + Dominik + Faux spectrale | Jambières | Lame de Doran | — | lames | 98 % |
| 5 | Hexoptique + Dominik + Cyclosabre voltaïque | Jambières | Arc de Doran | Dague | lames | 98 % |
| Gagnant avant l'audit | Yun Tal + Dominik + Arc axiomatique | Sorcier | Arc de Doran | Dague | lames | 96 % |
| Le plus joué | Lame du roi déchu + Guinsoo + Terminus | Sorcier | Lame de Doran | — | lames | 70 % |

Avance du premier sur le plus joué : +42 % (avant l'audit : +47 %).

Contrôle : 57 156 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 17 % au pire, pour 30 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Dominik + Percepteur + Cyclosabre voltaïque | lames | 100 % |
| Dominik | Yun Tal + Faux spectrale + Rancune de Serylda | lames | 97 % |
| Yun Tal ni Dominik | Kraken + Percepteur + Rancune de Serylda | lames | 92 % |
| Déluge de lames | Yun Tal + Dominik + Faux spectrale | attaque soutenue | 93 % |
| aucun des trois | Percepteur + Rancune de Serylda + Cyclosabre voltaïque | attaque soutenue | 86 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Percepteur → Cyclosabre voltaïque → Jambières → Dominik | Arc de Doran | +19 % |
| Terminus → Guinsoo → Sorcier → Lame du roi déchu | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Percepteur → Cyclosabre voltaïque → Jambières → Dominik → Lame d'infini → Yun Tal | +1 % | +23 % | +7 % | +27 % | +32 % | +28 % | +43 % | +43 % | +57 % |

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Lame tempête + Faux spectrale + Arc axiomatique | lames | +68 % | +18 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Lame tempête + Faux spectrale + Arc axiomatique | lames | +49 % | +18 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Faux spectrale + Cyclosabre voltaïque | attaque soutenue | +37 % | +15 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Dominik + Guinsoo + Percepteur | attaque soutenue | +43 % | +35 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Arc axiomatique | lames | +40 % | +28 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Arc axiomatique | lames | +40 % | +28 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Dominik + Ouragan de Runaan * + Glaive d'ombre * | tempo | +44 % | +53 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Yun Tal + Dominik + Faux spectrale | attaque soutenue | +42 % | +14 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Glaive d'ombre * + Rancune de Serylda + Cyclosabre voltaïque | lames | +97 % | +36 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Dominik + Faux spectrale + Percepteur | lames | +70 % | +3 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Yun Tal + Dominik + Percepteur | tempo | +30 % | +13 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Yun Tal + Dominik + Faux spectrale | lames | +34 % | +10 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Yun Tal + Dominik + Faux spectrale | lames | +39 % | +21 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 65 % | 65 % | sans menace | 1811 | — | 91 % |
| Burst 2 s | plus joué | 0 % | 0 % | sans menace | 1372 | — | 100 % |
| Burst 3 s | meilleur | 100 % | 100 % | sans menace | 1857 | — | 98 % |
| Burst 3 s | plus joué | 100 % | 100 % | sans menace | 1857 | — | 100 % |
| Combat 5 s | meilleur | 100 % | 0 % | sans menace | 3939 | — | 86 % |
| Combat 5 s | plus joué | 100 % | 0 % | sans menace | 3258 | — | 81 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 5967 | — | 88 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 5165 | — | 85 % |
| Combat 12 s | meilleur | 100 % | 100 % | sans menace | 7699 | — | 90 % |
| Combat 12 s | plus joué | 100 % | 44 % | sans menace | 7580 | — | 89 % |
| Combat 15 s | meilleur | 100 % | 100 % | sans menace | 7700 | — | 90 % |
| Combat 15 s | plus joué | 100 % | 100 % | sans menace | 7700 | — | 90 % |
| Groupe serré | meilleur | 100 % | 30 % | sans menace | 7359 | 2215 | 91 % |
| Groupe serré | plus joué | 100 % | 0 % | sans menace | 5130 | 0 | 83 % |
| Frontline | meilleur | 100 % | 100 % | sans menace | 6057 | — | 99 % |
| Frontline | plus joué | 100 % | 100 % | sans menace | 6057 | — | 96 % |
| Assassin | meilleur | 100 % | 100 % | 100 %, fini en 2,2 s | 1857 | — | 69 % |
| Assassin | plus joué | 100 % | 100 % | 100 %, fini en 3,4 s | 1857 | — | 72 % |
| Cible mobile | meilleur | 98 % | 98 % | sans menace | 2801 | — | 72 % |
| Cible mobile | plus joué | 68 % | 68 % | sans menace | 2698 | — | 63 % |
| Combat haché | meilleur | 100 % | 67 % | sans menace | 4454 | — | 40 % |
| Combat haché | plus joué | 92 % | 0 % | sans menace | 3274 | — | 43 % |
| Support engage | meilleur | 17 % | 17 % | sans menace | 2501 | — | 97 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 1874 | — | 97 % |
| Support protecteur | meilleur | 100 % | 100 % | 100 %, fini en 6,8 s | 5843 | — | 96 % |
| Support protecteur | plus joué | 100 % | 100 % | 100 %, fini en 8,8 s | 5843 | — | 97 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Dominik + Percepteur + Cyclosabre voltaïque | 1,8 s | 2,0 s | 3,1 s | 42 % | 89 % | 100 % | 100 % | 96 % | 97 % |
| Lame du roi déchu + Guinsoo + Terminus | 2,4 s | 3,1 s | 4,2 s | 0 % | 43 % | 98 % | 100 % | 85 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Dominik + Percepteur + Cyclosabre voltaïque | 2,8 s | 3,5 s | 4,7 s | 0 % | 15 % | 94 % | 100 % | 80 % | 95 % |
| Lame du roi déchu + Guinsoo + Terminus | 3,8 s | 4,4 s | 5,8 s | 0 % | 0 % | 72 % | 100 % | 67 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Dominik + Percepteur + Cyclosabre voltaïque | 3,2 s | 4,2 s | 5,6 s | 0 % | 0 % | 81 % | 100 % | 72 % | 98 % |
| Lame du roi déchu + Guinsoo + Terminus | 4,8 s | 5,5 s | 7,1 s | 0 % | 0 % | 19 % | 97 % | 52 % | — |

## Meilleurs compromis

195 builds gardent au moins 90 % de la meilleure vitesse ; 41 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Dominik + Percepteur + Cyclosabre voltaïque, Jambières | 100 % | 2813 | 2813 |
| Vitesse contre un tank | Dominik + Faux spectrale + Percepteur, Jambières | 100 % | +0 % | — |
| Survie physique | Yun Tal + Couperet noir + Cyclosabre voltaïque, Jambières (réduit l'armure pour l'équipe) | 91 % | 3672 | 2979 |
| Survie magique | Yun Tal + Couperet noir + Cyclosabre voltaïque, Jambières (réduit l'armure pour l'équipe) | 91 % | 3072 | 2492 |
| Vitesse de déplacement | Dominik + Danseur fantôme + Faux spectrale, Jambières (traverse les unités) | 92 % | 413 | 375 |
| Portée | Dominik + Canon ultrarapide + Faux spectrale, Jambières | 91 % | 700 | 550 |
| Soins par seconde | Dominik + Pistolame Hextech + Cyclosabre voltaïque, Jambières | 90 % | 102/s | 14/s |
| Vitesse en conditions difficiles | Dominik + Faux spectrale + Percepteur, Jambières | 100 % | +15 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Percepteur + Rancune de Serylda + Cyclosabre voltaïque) |
|---|---|---|
| Réglage normal | +48 % | +16 % |
| Cumuls pleins dès l'achat (avant l'audit) | +48 % | +16 % |
| Yun Tal et Muramana à zéro | +48 % | +16 % |
| Dominik sans bonus de PV | +34 % | +5 % |
| Cible mobile | +74 % | +6 % |
| Combat de 3 s | +46 % | +29 % |
| Dégâts reçus | +48 % | +16 % |
| Bonus en % additionnés | +48 % | +16 % |
| 0,35 s perdue par compétence à viser | +48 % | +16 % |
| Même pause après chaque attaque | +45 % | +5 % |
| Q seul | +24 % | +5 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 0 %, Dominik 3 %, Déluge de lames 7 %.

Retirer Yun Tal et Dominik ensemble coûte 8 %, 5 % de plus que séparément, donc ils se remplacent l'un l'autre. Retirer les trois coûte 16 %, à peu près autant que séparément.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Dominik sans bonus de PV » et « Combat de 3 s » (+3 %).

- Face au plus joué, aucune des 32 combinaisons n'inverse le classement.
- Face au meilleur sans les trois, le classement s'inverse avec : Dominik sans bonus de PV + Cible mobile (−7 %). 8 cas sur 32.

Effet du patch 16.24 sur la vitesse : +1,0 % pour le plus rapide, +1,5 % pour le plus joué.

# Ezreal

## Au même or : 10450 après l'objet de départ, niveau 13

155 726 builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.

|  | Build | Bottes | Départ | En plus | Rune | Vitesse |
|---|---|---|---|---|---|---|
| 1 | Hexoptique + Yun Tal + Dominik | Jambières | Arc de Doran | Dague | lames | 100 % |
| 2 | Yun Tal + Dominik + Percepteur | Jambières | Arc de Doran | — | lames | 99 % |
| 3 | Yun Tal + Dominik + Faux spectrale | Jambières | Lame de Doran | — | lames | 95 % |
| 4 | Muramana + Dominik + Faux spectrale | Jambières | Arc de Doran | — | lames | 94 % |
| 5 | Muramana + Yun Tal + Dominik | Jambières | Arc de Doran | — | lames | 94 % |
| Le plus joué | Force de la trinité + Muramana + Lance de Shojin | Jambières | Arc de Doran | — | attaque soutenue | 66 % |

Avance du premier sur le plus joué : +52 % (avant l'audit : +50 %).

Contrôle : 33 414 builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur 250 builds tirés au hasard et refaits sans raccourci, la borne se trompe de 4 % au pire, pour 15 % de marge. Contrôle constaté, pas une preuve.

Le meilleur build quand on retire un favori :

| Sans | Build | Rune | Vitesse |
|---|---|---|---|
| Yun Tal | Muramana + Dominik + Faux spectrale | lames | 94 % |
| Dominik | Hexoptique + Lame d'infini + Yun Tal | lames | 93 % |
| Yun Tal ni Dominik | Muramana + Rappel mortel + Faux spectrale | lames | 88 % |
| Déluge de lames | Yun Tal + Dominik + Percepteur | attaque soutenue | 95 % |
| aucun des trois | Muramana + Rappel mortel + Faux spectrale | attaque soutenue | 84 % |

## Montée en puissance

De la 3e à la 23e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.

| Ordre d'achat | Départ | Puissance cumulée face au plus joué |
|---|---|---|
| Muramana → Faux spectrale → Jambières → Dominik | Arc de Doran | +15 % |
| Hexoptique → Yun Tal → Jambières → Dominik | Arc de Doran | +11 % |
| Muramana → Force de la trinité → Jambières → Lance de Shojin | Arc de Doran | référence |

Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.

| Minute | 6 | 9 | 12 | 15 | 18 | 21 | 23 | 28 | 33 |
|---|---|---|---|---|---|---|---|---|---|
| Or médian | 2280 | 3450 | 4820 | 6557 | 8226 | 9874 | 10985 | 13790 | 16572 |
| Niveau | 5 | 7 | 8 | 9 | 11 | 12 | 13 | 14 | 16 |
| Muramana → Faux spectrale → Jambières → Dominik → Yun Tal → Lame d'infini | +1 % | +2 % | +2 % | +42 % | +17 % | +21 % | +47 % | +37 % | +32 % |
| Hexoptique → Yun Tal → Jambières → Dominik → Lame d'infini → Cyclosabre voltaïque | +8 % | +17 % | +6 % | +16 % | −0 % | +18 % | +44 % | +53 % | +67 % |

Avance cumulée selon le rythme d'acquisition des cumuls (Yun Tal : 1, 1,5 ou 2 attaques par sbire tué, hypothèse) :

| Ordre d'achat | lent | moyen | rapide | déjà faits |
|---|---|---|---|---|
| Muramana → Faux spectrale → Jambières → Dominik | +15 % | +15 % | +15 % | +16 % |
| Hexoptique → Yun Tal → Jambières → Dominik | +10 % | +11 % | +12 % | +12 % |

## Selon la situation

Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.

| Situation | Meilleur build | Rune | Face au plus joué | Face au premier du classement général |
|---|---|---|---|---|
| **Burst 2 s** (cible fragile, 2 s à portée, sans pause) | Yun Tal + Dominik + Percepteur | lames | +50 % | +3 % |
| **Burst 3 s** (cible fragile, 3 s à portée, sans pause) | Yun Tal + Rappel mortel + Percepteur | lames | +62 % | +14 % |
| **Combat 5 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Kraken | lames | +30 % | +11 % |
| **Combat 8 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Percepteur | attaque soutenue | +30 % | +9 % |
| **Combat 12 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Kraken | tempo | +35 % | +8 % |
| **Combat 15 s** (fragile, puis combattant, puis tank, un par un) | Yun Tal + Dominik + Kraken | tempo | +48 % | +8 % |
| **Groupe serré** (les trois cibles collées, 8 s) | Dominik + Ouragan de Runaan * + Lame du roi déchu | tempo | +99 % | +42 % |
| **Frontline** (deux tanks l'un après l'autre, 12 s, à distance maximale) | Hexoptique + Yun Tal + Dominik | tempo | +67 % | +9 % |
| **Assassin** (550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible) | Muramana + Glaive d'ombre * + Faux spectrale | lames | +41 % | +34 % |
| **Cible mobile** (une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s) | Yun Tal + Dominik + Faux spectrale | lames | +62 % | +3 % |
| **Combat haché** (deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s) | Hexoptique + Muramana + Dominik | lames | +50 % | +4 % |
| **Support engage** (combattant immobilisé 2,5 s : tout touche) | Muramana + Dominik + Cyclosabre voltaïque | lames | +47 % | +17 % |
| **Support protecteur** (bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s) | Hexoptique + Yun Tal + Dominik | tempo | +39 % | +10 % |

| Situation | Build | Tue la 1re cible | Tout tuer | Survie | Dégâts | Dont zone | Temps à attaquer |
|---|---|---|---|---|---|---|---|
| Burst 2 s | meilleur | 45 % | 45 % | sans menace | 1593 | — | 88 % |
| Burst 2 s | plus joué | 0 % | 0 % | sans menace | 1126 | — | 99 % |
| Burst 3 s | meilleur | 86 % | 86 % | sans menace | 1822 | — | 95 % |
| Burst 3 s | plus joué | 41 % | 41 % | sans menace | 1547 | — | 59 % |
| Combat 5 s | meilleur | 99 % | 0 % | sans menace | 2684 | — | 69 % |
| Combat 5 s | plus joué | 85 % | 0 % | sans menace | 2204 | — | 54 % |
| Combat 8 s | meilleur | 100 % | 0 % | sans menace | 4104 | — | 71 % |
| Combat 8 s | plus joué | 100 % | 0 % | sans menace | 3211 | — | 61 % |
| Combat 12 s | meilleur | 100 % | 0 % | sans menace | 5906 | — | 65 % |
| Combat 12 s | plus joué | 100 % | 0 % | sans menace | 4458 | — | 63 % |
| Combat 15 s | meilleur | 100 % | 34 % | sans menace | 7216 | — | 66 % |
| Combat 15 s | plus joué | 100 % | 0 % | sans menace | 5245 | — | 65 % |
| Groupe serré | meilleur | 86 % | 0 % | sans menace | 6414 | 3450 | 61 % |
| Groupe serré | plus joué | 55 % | 0 % | sans menace | 3434 | 570 | 60 % |
| Frontline | meilleur | 100 % | 26 % | sans menace | 5557 | — | 81 % |
| Frontline | plus joué | 77 % | 0 % | sans menace | 3356 | — | 71 % |
| Assassin | meilleur | 96 % | 96 % | 100 %, fini en 3,2 s | 1849 | — | 42 % |
| Assassin | plus joué | 86 % | 86 % | 100 %, fini en 4,0 s | 1815 | — | 47 % |
| Cible mobile | meilleur | 15 % | 15 % | sans menace | 2209 | — | 51 % |
| Cible mobile | plus joué | 1 % | 1 % | sans menace | 1459 | — | 42 % |
| Combat haché | meilleur | 88 % | 4 % | sans menace | 3440 | — | 32 % |
| Combat haché | plus joué | 28 % | 0 % | sans menace | 2497 | — | 30 % |
| Support engage | meilleur | 1 % | 1 % | sans menace | 2149 | — | 87 % |
| Support engage | plus joué | 0 % | 0 % | sans menace | 1436 | — | 43 % |
| Support protecteur | meilleur | 100 % | 0 % | 0 %, fini en 9,2 s | 4613 | — | 78 % |
| Support protecteur | plus joué | 91 % | 0 % | 100 %, fini en 10,0 s | 3419 | — | 70 % |

## Combats tirés au sort

4 000 combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).

**Cible : fragile** (1857 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Hexoptique + Yun Tal + Dominik | 2,0 s | 2,9 s | 4,2 s | 10 % | 55 % | 97 % | 100 % | 87 % | 81 % |
| Force de la trinité + Muramana + Lance de Shojin | 2,3 s | 3,7 s | 6,3 s | 8 % | 30 % | 78 % | 99 % | 75 % | — |

Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.

**Cible : combattant** (2813 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Hexoptique + Yun Tal + Dominik | 3,9 s | 5,3 s | 7,4 s | 0 % | 0 % | 38 % | 94 % | 55 % | 96 % |
| Force de la trinité + Muramana + Lance de Shojin | 5,2 s | 7,9 s | 11,6 s | 0 % | 0 % | 5 % | 51 % | 26 % | — |

**Cible : tank** (3026 PV)

| Build | Bon combat | Médian | Mauvais combat | Tue en 2 s | 3 s | 5 s | 8 s | Avant sa fuite | Plus rapide que le plus joué |
|---|---|---|---|---|---|---|---|---|---|
| Hexoptique + Yun Tal + Dominik | 5,6 s | 7,4 s | 9,9 s | 0 % | 0 % | 3 % | 63 % | 31 % | 99 % |
| Force de la trinité + Muramana + Lance de Shojin | 8,2 s | 11,5 s | 16,1 s | 0 % | 0 % | 0 % | 9 % | 5 % | — |

## Meilleurs compromis

26 builds gardent au moins 90 % de la meilleure vitesse ; 10 ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :

| Qualité | Build | Vitesse | Valeur | Le plus rapide a |
|---|---|---|---|---|
| Dégâts en 3 s | Yun Tal + Dominik + Cyclosabre voltaïque, Jambières | 92 % | 1773 | 1617 |
| Vitesse contre un tank | Hexoptique + Yun Tal + Dominik, Jambières | 100 % | +0 % | — |
| Survie physique | Yun Tal + Dominik + Faux spectrale, Jambières | 95 % | 3165 | 3029 |
| Survie magique | Yun Tal + Dominik + Faux spectrale, Jambières | 95 % | 2701 | 2585 |
| Vitesse de déplacement | Yun Tal + Dominik + Kraken, Jambières | 93 % | 385 | 370 |
| Portée | Hexoptique + Yun Tal + Dominik, Jambières | 100 % | 550 | 550 |
| Soins par seconde | Yun Tal + Dominik + Faux spectrale, Jambières | 95 % | 9/s | 7/s |
| Vitesse en conditions difficiles | Yun Tal + Dominik + Percepteur, Jambières | 99 % | +1 % | — |

## Pourquoi il gagne

Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :

| Hypothèse | Face au plus joué | Face au meilleur sans les trois (Muramana + Rappel mortel + Faux spectrale) |
|---|---|---|
| Réglage normal | +44 % | +18 % |
| Cumuls pleins dès l'achat (avant l'audit) | +44 % | +18 % |
| Yun Tal et Muramana à zéro | +51 % | +20 % |
| Dominik sans bonus de PV | +34 % | +9 % |
| Cible mobile | +64 % | +22 % |
| Combat de 3 s | +48 % | +16 % |
| Dégâts reçus | +31 % | +22 % |
| Bonus en % additionnés | +44 % | +18 % |
| 0,35 s perdue par compétence à viser | +64 % | +33 % |
| Même pause après chaque attaque | +25 % | +7 % |
| Q seul | +71 % | +30 % |

Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal 6 %, Dominik 8 %, Déluge de lames 5 %.

Retirer Yun Tal et Dominik ensemble coûte 13 %, 1 % de moins que séparément, donc ils se renforcent. Retirer les trois coûte 19 %, à peu près autant que séparément.

Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « Cible mobile » et « Combat de 3 s » (−6 %).

- Face au plus joué, aucune des 32 combinaisons n'inverse le classement.
- Face au meilleur sans les trois, aucune des 32 combinaisons n'inverse le classement.

Effet du patch 16.24 sur la vitesse : +0,0 % pour le plus rapide, +0,0 % pour le plus joué.
