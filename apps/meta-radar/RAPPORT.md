# Prototype du moteur mécanique : Kai'Sa et Kog'Maw

Patch 16.24, niveau 13, 3 objets et bottes, 10400 or au plus. Fichier produit par `bun run report`.

**Ce que mesurent les chiffres** : la vitesse pour tuer une cible seule, en dégâts simulés. Ce n'est ni un winrate, ni une prédiction de winrate. Portée, mobilité et survie du tireur ne sont pas notées.

Les objets marqués * ont un effet de dégâts non calculé : leur note est un minimum.

## Kai'Sa

153 740 builds essayés, sans regarder leur popularité. Le build le plus joué est 96e, à 85 % de la vitesse du premier.

### Meilleurs builds en conditions réalistes

| Build | Or | Vitesse | Fragile (s) | Combattant (s) | Tank (s) | Pire cas |
|---|---|---|---|---|---|---|
| Flèches des Yun Tal + Salutations de Dominik + Percepteur + Jambières du berzerker | 10400 | 100 % | 2.6 | 4.9 | 6.0 | 97 % |
| Flèches des Yun Tal + Salutations de Dominik + Tueur de krakens + Jambières du berzerker | 10400 | 99 % | 2.7 | 4.8 | 6.2 | 94 % |
| Lunettes Hextech C44 + Flèches des Yun Tal + Salutations de Dominik + Jambières du berzerker | 10200 | 98 % | 2.7 | 5.0 | 6.0 | 93 % |
| Flèches des Yun Tal + Salutations de Dominik + Lame enragée de Guinsoo + Jambières du berzerker | 10400 | 97 % | 2.9 | 4.8 | 6.1 | 88 % |
| Muramana + Flèches des Yun Tal + Salutations de Dominik + Jambières du berzerker | 10300 | 96 % | 2.8 | 5.2 | 6.2 | 89 % |
| Flèches des Yun Tal + Salutations de Dominik + Glaive d'ombre * + Jambières du berzerker | 10200 | 95 % | 2.8 | 5.2 | 6.3 | 92 % |
| Briseur de bastion + Flèches des Yun Tal + Salutations de Dominik + Jambières du berzerker | 10400 | 95 % | 2.8 | 5.2 | 6.3 | 92 % |
| Flèches des Yun Tal + Salutations de Dominik + Cyclosabre voltaïque + Jambières du berzerker | 10400 | 95 % | 2.7 | 5.3 | 6.3 | 84 % |
| Tueur de krakens + Lame enragée de Guinsoo + Terminus + Jambières du berzerker | 10100 | 85 % | 3.3 | 5.7 | 6.8 | 78 % |

La dernière ligne est le build le plus joué. « Pire cas » : part de la meilleure vitesse connue dans la moins bonne des six situations réalistes ou difficiles.

### Bons surtout en conditions parfaites

| Build | Parfait | Difficile |
|---|---|---|
| Flèches des Yun Tal + Lame tempête + Cyclosabre voltaïque + Jambières du berzerker | 85 % | 75 % |
| Flèches des Yun Tal + Lame tempête + Pistolame Hextech + Jambières du berzerker | 88 % | 79 % |
| Flèches des Yun Tal + Rappel mortel + Cyclosabre voltaïque + Jambières du berzerker | 86 % | 77 % |

### Le résultat dépend-il d'une hypothèse ?

Avance de **Flèches des Yun Tal + Salutations de Dominik + Percepteur + Jambières du berzerker** (lames) sur le build le plus joué (lames), chacun avec ses meilleures runes :

| Hypothèse | Avance |
|---|---|
| Réglage normal | +25 % |
| Bonus en % additionnés | +25 % |
| 0,35 s perdue par compétence à viser | +26 % |
| Yun Tal et Muramana sans aucun cumul | +14 % |
| Aube et crépuscule ne répète rien | +25 % |
| Q seul | +24 % |
| Tout à la fois | +9 % |

**Verdict : solide sur le papier.** L'avance reste d'au moins +14 % quand on retire une hypothèse.

### Détail contre le combattant, conditions réalistes

| Build | Dégâts en 3 s | Temps pour tuer | Dégâts/s pour 1000 or | Physique / magique / brut | Compétences |
|---|---|---|---|---|---|
| Flèches des Yun Tal + Salutations de Dominik + Percepteur + Jambières du berzerker | 2026 | 4.8 s | 56 | 85 % / 11 % / 4 % | QE |
| Tueur de krakens + Lame enragée de Guinsoo + Terminus + Jambières du berzerker | 1287 | 5.7 s | 49 | 54 % / 43 % / 4 % | QWE |

Ordre d'achat conseillé : Flèches des Yun Tal → Salutations de Dominik → Percepteur. Le pire ordre tue 10 % moins vite pendant la montée en puissance.

### Effet du patch 16.23 → 16.24

|  | Vitesse pour tuer |
|---|---|
| Build le plus joué | −0,5 % |
| Build trouvé | −0,5 % |
| Meilleur build de chaque patch | −0,3 % |

## Kog'Maw

153 740 builds essayés, sans regarder leur popularité. Le build le plus joué est 5138e, à 71 % de la vitesse du premier.

### Meilleurs builds en conditions réalistes

| Build | Or | Vitesse | Fragile (s) | Combattant (s) | Tank (s) | Pire cas |
|---|---|---|---|---|---|---|
| Aube et crépuscule + Dent de Nashor + Flamme-ombre + Chaussures de sorcier | 10300 | 100 % | 1.8 | 3.1 | 5.1 | 85 % |
| Aube et crépuscule + Dent de Nashor + Bâton du vide + Chaussures de sorcier | 10100 | 100 % | 2.0 | 3.2 | 4.5 | 84 % |
| Aube et crépuscule + Bâton du vide + Flamme-ombre + Jambières du berzerker | 10400 | 98 % | 2.0 | 3.3 | 4.6 | 85 % |
| Aube et crépuscule + Bâton du vide + Pistolame Hextech + Chaussures de sorcier | 10200 | 97 % | 1.8 | 3.5 | 4.7 | 82 % |
| Aube et crépuscule + Bâton du vide + Flamme-ombre + Chaussures de sorcier | 10400 | 97 % | 2.1 | 3.4 | 4.5 | 82 % |
| Aube et crépuscule + Dent de Nashor + Flamme-ombre + Jambières du berzerker | 10300 | 95 % | 1.9 | 3.5 | 5.0 | 79 % |
| Aube et crépuscule + Dent de Nashor + Pistolame Hextech + Chaussures de sorcier | 10100 | 95 % | 1.8 | 3.7 | 5.1 | 72 % |
| Flèches des Yun Tal + Salutations de Dominik + Cyclosabre voltaïque + Jambières du berzerker | 10400 | 93 % | 2.0 | 3.5 | 4.8 | 56 % |
| Lame enragée de Guinsoo + Tremblelame navori + Terminus + Jambières du berzerker | 9750 | 71 % | 3.3 | 4.5 | 5.4 | 52 % |

La dernière ligne est le build le plus joué. « Pire cas » : part de la meilleure vitesse connue dans la moins bonne des six situations réalistes ou difficiles.

### Bons surtout en conditions parfaites

| Build | Parfait | Difficile |
|---|---|---|
| Coiffe de Rabadon + Pistolame Hextech + Onde orageuse * + Chaussures de sorcier | 96 % | 55 % |
| Bâton du vide + Pistolame Hextech + Flamme-ombre + Chaussures de sorcier | 100 % | 61 % |
| Pistolame Hextech + Flamme-ombre + Écho de Luden + Chaussures de sorcier | 94 % | 58 % |

### Le résultat dépend-il d'une hypothèse ?

Avance de **Aube et crépuscule + Dent de Nashor + Flamme-ombre + Chaussures de sorcier** (lames) sur le build le plus joué (lames), chacun avec ses meilleures runes :

| Hypothèse | Avance |
|---|---|
| Réglage normal | +46 % |
| Bonus en % additionnés | +46 % |
| 0,35 s perdue par compétence à viser | +14 % |
| Yun Tal et Muramana sans aucun cumul | +46 % |
| Aube et crépuscule ne répète rien | +22 % |
| W seul | −16 % |
| Tout à la fois | −28 % |

**Verdict : fragile.** Sans l'une de ces hypothèses, l'avance tombe à −16 %.

### Détail contre le combattant, conditions réalistes

| Build | Dégâts en 3 s | Temps pour tuer | Dégâts/s pour 1000 or | Physique / magique / brut | Compétences |
|---|---|---|---|---|---|
| Aube et crépuscule + Dent de Nashor + Flamme-ombre + Chaussures de sorcier | 2633 | 3.3 s | 82 | 7 % / 88 % / 5 % | WQR |
| Lame enragée de Guinsoo + Tremblelame navori + Terminus + Jambières du berzerker | 1837 | 4.4 s | 66 | 28 % / 69 % / 3 % | WQR |

Ordre d'achat conseillé : Aube et crépuscule → Flamme-ombre → Dent de Nashor. Le pire ordre tue 9 % moins vite pendant la montée en puissance.

### Effet du patch 16.23 → 16.24

|  | Vitesse pour tuer |
|---|---|
| Build le plus joué | 0,0 % |
| Build trouvé | 0,0 % |
| Meilleur build de chaque patch | 0,0 % |
