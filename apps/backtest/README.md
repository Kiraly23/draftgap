# Évaluer le modèle de draft

Les commandes se lancent depuis la racine du dépôt sous Bun. Les deux parcours utilisent des parties classées solo/duo, file 420. Ils mesurent les probabilités après verrouillage. Le bénéfice causal d’un conseil de pick demande une expérience distincte.

## Prédictions enregistrées dans l’application

Dans la version de bureau, ouvrir **Analyse**, puis **L’app avait-elle raison ?** et **Copier le JSON**. Enregistrer le tableau dans `apps/backtest/records.json`. Le fichier contient les matchs terminés du compte actif. Il exclut le PUUID mais contient les identifiants des matchs, leur date et les champions. Le conserver localement.

```sh
bun run --filter @draftgap/backtest start run --records records.json --elo emerald_plus --risk medium
```

Le modèle 3.13.0 enregistre avant le résultat les trois contributions de la draft, les poids, les hypothèses de rôle et les dates des deux sources. Le calcul vérifie que les contributions reproduisent la prédiction initiale. Le dernier conseil pendant la sélection est joint lorsque le client fournit le même identifiant de partie. Le journal conserve les 500 entrées les plus récentes. Les enregistrements plus anciens sans contributions restent disponibles dans l’application mais ne peuvent pas servir à réajuster les poids.

Le rapport filtre la version, la file, le rang des données et le réglage de risque. Il écarte les fiches sans issue, les remakes et les parties où la force individuelle était désactivée. Le point de vue est celui du joueur. Les fichiers de comptes différents doivent rester séparés.

Chaque partie écartée reçoit un seul motif : le premier contrôle qu’elle échoue. Le détail figure dans `exclusions`, et la somme des motifs plus les parties retenues redonne exactement le nombre de parties du fichier ; sinon la commande s’arrête. Avec `--records`, le compteur `replayMismatches` reprend le motif `replay-mismatch`. Une fiche présentant un terme ou un poids non numérique, ou un écart de probabilité supérieur à `1e-8` au rejeu, est écartée. Le calcul continue avec les fiches valides. Si le compteur est élevé, vérifier la provenance de l’export avant d’interpréter les résultats. Les contrôles sur les doublons et les trois journées minimales restent bloquants.

## Parties Riot et archives datées

Ce deuxième parcours fonctionne sans le journal de l’application. Il exprime le résultat du côté bleu et utilise les rôles finaux fournis par Riot. Ces rôles peuvent différer des hypothèses disponibles pendant la draft.

1. Définir `DATASET_BASE_URL` dans `apps/backtest/.env` pour utiliser le même dépôt public de données que `VITE_DATASET_BASE_URL` côté client. Le serveur historique reste le choix par défaut.
2. Capturer les deux fichiers avant les parties à évaluer. Répéter après les mises à jour. La capture écrit localement dans `apps/backtest/snapshots/`.
3. Définir `RIOT_API_KEY` localement pour la collecte. Les commandes de calcul et de capture n’en ont pas besoin.

```sh
bun run --filter @draftgap/backtest start capture --elo emerald_plus
bun run --filter @draftgap/backtest start fetch --riot-id "Nom#TAG" --count 500
bun run --filter @draftgap/backtest start run --drafts drafts.json --archive snapshots --elo emerald_plus
```

La commande de collecte conserve l’identifiant, l’heure de démarrage, la durée et la version de chaque partie complète. Elle exclut les abandons précoces signalés et les matchs de moins de cinq minutes. Pour chaque rencontre, le calcul charge la dernière capture strictement antérieure et vérifie le patch majeur et mineur. Les deux horodatages des données doivent précéder ou coïncider avec la capture. Sans source compatible, la partie est exclue. Une capture réalisée aujourd’hui ne permet donc pas de reconstituer les prévisions d’hier. Les anciens fichiers sans dates doivent être régénérés.

## Interpréter le rapport

- Les journées UTC sont réparties chronologiquement entre apprentissage, validation et test, environ 60 %, 20 % et 20 %. Trois journées distinctes sont le minimum technique. Les doublons sont refusés.
- Huit modèles sont comparés. Ils incluent la référence à 50 %, la fréquence empirique du côté observé sur l’apprentissage, les poids fixes, trois variantes sans certains termes, les 216 combinaisons de la grille et une régression logistique régularisée vers les poids initiaux.
- Le modèle `ridge` minimise la somme des pertes logarithmiques augmentée de `2 × Σ (poids − 1)²`. Pour une perte moyenne sur N parties, la pénalité équivalente vaut `(2/N) × Σ (poids − 1)²`. Son influence dépend aussi de l’amplitude des scores et des corrélations entre les trois termes. Aucun nombre de parties ne garantit à lui seul que cette influence est négligeable.
- La validation sélectionne un modèle par perte logarithmique. Le test mesure ensuite le choix figé. Les autres résultats de test sont descriptifs. Si le test sert à choisir une autre variante, réserver une nouvelle période à l’évaluation.
- Pour Brier et la perte logarithmique, les petites valeurs sont préférables. Les références à 50 % valent 0,25 et environ 0,6931. Les tranches donnent le nombre de parties, la prédiction moyenne et la fréquence observée.
- Un écart négatif de `selectedMinusFixedLogLoss.delta` favorise le modèle sélectionné. Dès dix journées de test, l’intervalle indicatif à 95 % rééchantillonne les journées par paires, 2 000 fois. En dessous, sa valeur est `null`.
- `verdict` résume le test : nombre de parties et de journées, puis `same-model` (la validation garde les poids fixes), `too-few-days` (moins de dix journées, pas d’intervalle), `better` (intervalle entièrement sous zéro), `worse` (entièrement au-dessus) ou `no-difference` (l’intervalle contient zéro). La même phrase s’affiche en français sur la sortie d’erreur.
- Une courte série personnelle reste exploratoire. Les résultats ne changent jamais automatiquement les réglages du joueur.

## Performance personnelle

`bun run apps/backtest/src/personal-simulation.ts [joueurs]` mesure, sur des
joueurs inventés dont le vrai niveau est connu, ce que vaut le bonus personnel
de la draft : erreur sur l'écart, victoire perdue par choix, demi-vie des
parties, et le bonus avant/après sur des cas types. La colonne « app » utilise
les réglages exacts de l'application, demi-vie de 180 jours comprise. Toutes
les méthodes voient les mêmes joueurs et les mêmes drafts, et chaque différence
est donnée avec son intervalle à 95 %.

Les données publiées ne contiennent aucun joueur : la dispersion des écarts
reste donc une hypothèse. Elle est testée à 0, 1, 2, 3 et 5 points, avec
quelques écarts extrêmes, et avec des écarts seulement négatifs, pour une forme
stable puis changeante. Ces intervalles disent la précision de la simulation,
pas que de vrais joueurs ressemblent à l'une de ces hypothèses.

## Normales et soloQ

`bun run apps/backtest/src/queue-simulation.ts [joueurs]` cherche si compter les
normales aide à choisir en soloQ. Sept méthodes : soloQ seule, normales comptées
autant, moitié moins ou quatre fois moins, normales seulement sous 100 parties de
soloQ, et deux modèles où l'écart a une part commune aux files et une part propre
à chacune. La ressemblance entre les écarts d'un même joueur en normale et en
soloQ va de 1 (identiques) à 0 (sans rapport).

Pour des écarts de 3 points, avec 700 joueurs :

- aucune méthode ne déplace le résultat de plus de 0,15 point de victoire par
  choix ;
- compter les normales aide si la ressemblance est de 0,8 ou plus, et dessert
  si elle est nulle ;
- à moitié poids, le gain est plus petit mais aucune perte nette n'apparaît.
  À 5 points d'écart, une petite perte apparaît aussi à ressemblance nulle.

Rien ne mesure cette ressemblance pour un vrai joueur : aucun poids n'a donc été
changé. La soloQ seule reste le réglage de départ, et les files se cochent à la
main. La flex n'est pas simulée à part : la question est la même.

## Réponses adverses

Deux commandes, sur deux fichiers « 30 jours » de dates différentes :

```sh
bun run apps/backtest/src/replies-measure.ts <ancien.json> <récent.json>
bun run apps/backtest/src/replies-compare.ts <ancien.json> <récent.json>
```

Les données ne disent pas qui a choisi en premier. Mais si le dernier à choisir
penche vers ce qui bat l'autre, les confrontations déséquilibrées se jouent plus
souvent que la popularité ne le prévoit, quel que soit le côté favorisé.

| Ce que le modèle ajoute à la popularité | Gain par partie (bits) |
|---|---|
| Support ou tireur adverse déjà choisi | 0,23 |
| Contre-choix, top | 0,008 |
| Contre-choix, jungle et milieu | 0,001 |
| Contre-choix, tireur et support | 0,0002 ou moins |

- Le modèle appris sur le fichier du 11 décembre est jugé sur celui du 23. Les
  deux fenêtres partagent 18 jours sur 30 : ce n'est pas un test sur des parties
  entièrement nouvelles. À refaire avec deux fichiers sans jour commun.
- La mesure mélange les contre-choix et les bans qui les empêchent.
- La popularité compte les parties où le champion était banni : un champion très
  banni est sous-estimé quand il reste ouvert.
- L'ordre des picks et le rang de chaque joueur ne sont pas connus.

## Plafond de la maîtrise

`bun run apps/backtest/src/mastery-cap-simulation.ts <30-jours.json> [joueurs]`
cherche de combien de points un champion mieux maîtrisé peut être devancé et
rester conseillé. Drafts, scores et marges viennent des vraies données ; les
joueurs sont inventés. Avec 250 joueurs par ligne, perte moyenne par choix :

| Coût d'un champion jamais joué | 0 | 0,5 | 1 | 1,5 | 2 | 3 | aucun |
|---|---|---|---|---|---|---|---|
| 0 point | 3,92 | 3,97 | 4,09 | 4,30 | 4,58 | 5,20 | 5,52 |
| 2 points | 3,87 | 3,83 | 3,84 | 3,91 | 4,07 | 4,47 | 4,70 |
| **4 points** | 3,95 | 3,82 | 3,71 | **3,66** | 3,69 | 3,87 | 4,02 |
| 8 points | 4,68 | 4,36 | 4,02 | 3,72 | 3,50 | 3,24 | 3,19 |

Le coût retenu est 4 points, divisé par deux après dix parties : il redonne 0,44
victoire perdue sur 20 parties et 0,73 sur 50, contre 0,44 et 0,67 chez de vrais
joueurs ([winrate.gg](https://winrate.gg/articles/how-many-games-to-learn-a-champion),
95 millions de parties). Le plafond est donc de 1,5 point. Entre 1 et 2 points, la
différence est petite. Un plafond rend le conseil un peu moins stable : 16 % de
changements quand les scores bougent de 0,3 point, contre 14 % sans plafond.

## Exposition d'un pick

`bun run apps/backtest/src/exposure-measure.ts <ancien.json> <récent.json>`
regarde si l'exposition (réponses probables moins leur cinquième le plus
défavorable) tient d'une fenêtre à l'autre.

| Rôle | Exposition, en points de winrate | Corrélation entre fenêtres | Même mot | Corrélation avec la popularité |
|---|---|---|---|---|
| Top | 1,6 à 3,4 | 0,92 | 69 % | −0,06 |
| Jungle | 1,3 à 2,3 | 0,82 | 70 % | −0,21 |
| Milieu | 1,4 à 2,9 | 0,97 | 90 % | −0,07 |
| Tireur | 2,3 à 4,6 | 0,97 | 81 % | −0,26 |
| Support | 2,3 à 4,2 | 0,93 | 69 % | −0,23 |

**Exploratoire** : fenêtres du 11 et du 23 décembre 2026, 18 jours en commun sur
30. Elles se ressemblent donc en partie parce qu'elles contiennent les mêmes
parties. À refaire avec deux fenêtres séparées, possible à partir du 10 janvier
2027. Un seul champion de jungle passe de « peu » à « très » exposé, aucun ailleurs.

### Rôles incertains et bans

Un contre pèse sa probabilité **et** celle que son rôle soit encore ouvert : 30 %
sur un rôle ouvert à 10 % compte 3 %. Un champion jouable tireur et support n'est
nommé qu'une fois, avec ses deux chances additionnées.

Le mot (peu, moyennement, très exposé) suit les bans. L'échelle reste celle d'une
draft sans ban ; c'est l'exposition du moment que l'on place dessus. Part des
champions dont le mot change, fenêtre du 23 décembre :

| Rôle | Pire contre banni | Trois contres bannis | Dix plus joués bannis |
|---|---|---|---|
| Top | 27 % baissent | 57 % baissent | 2 % baissent, 5 % montent |
| Jungle | 35 % baissent, 2 % montent | 56 % baissent | 2 % baissent, 19 % montent |
| Milieu | 31 % baissent, 3 % montent | 49 % baissent | 3 % baissent, 10 % montent |
| Tireur | 24 % baissent | 41 % baissent | 7 % baissent, 24 % montent |
| Support | 28 % baissent | 47 % baissent | 19 % baissent, 14 % montent |

Un ban peut aussi faire monter le mot : il laisse plus de place aux autres contres.

L'exposition ne touche ni au score ni au classement.

## Bans protecteurs

`bun run apps/backtest/src/protect-measure.ts <ancien.json> <récent.json>` compare,
pour chaque champion courant, le ban conseillé à d'autres façons de bannir. Gain
moyen pour ce pick sur sa voie, en points de winrate estimés :

| Rôle | Meilleur ban | Choisi sur l'autre fenêtre | Le plus joué | Au hasard | Même ban |
|---|---|---|---|---|---|
| Top | 0,20 | 0,18 | 0,00 | 0,00 | 69 % |
| Jungle | 0,10 | 0,09 | −0,02 | 0,01 | 57 % |
| Milieu | 0,16 | 0,16 | −0,02 | −0,01 | 77 % |
| Tireur | 0,14 | 0,13 | 0,00 | 0,01 | 67 % |
| Support | 0,15 | 0,12 | −0,02 | 0,01 | 51 % |

Le gain est petit mais tient quand le ban est choisi sur l'autre fenêtre.
**Exploratoire** : même recouvrement de 18 jours que plus haut. C'est une estimation
par les matchups, pas un gain mesuré en partie.
