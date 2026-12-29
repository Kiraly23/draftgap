# Meta Radar · Hypothèses et sources des profils ADC

Le [radar](RADAR.md) compare les dégâts d’un champion avec plusieurs équipements au même budget. Les trios choisis comme repères délimitent la recherche. Aucune fréquence de jeu n’entre dans les dégâts. Un trio différent de la référence peut être courant en partie.

## Vayne

Le moteur déclenchait la recharge de Roulade au lancement du sort. La [note 9.1 de Riot](https://www.leagueoflegends.com/en-us/news/game-updates/patch-9-1-notes/) indique que la recharge commence lorsque Vayne tire l’attaque renforcée. Les durées, ratios et réductions appliqués viennent des données du dépôt pour chaque patch. Les calculs TypeScript et Python traitent le tir à la fin de sa préparation, sans temps de vol. Si le bonus expire sans tir, le modèle lance la recharge à l’expiration. Sa durée de trois secondes commence à la fin de la roulade simulée.

Le contrôle indépendant Python couvre 206 combats de référence pour les six anciens champions. Le changement de recharge modifie les résultats de 51 cas, tous sur Vayne. Les tests isolent également l’expiration du bonus et le premier tir possible après une période de déplacement.

L’[analyse de Vayne](VAYNE.md) fixe les trios avant les simulations. Elle compare une ouverture à froid à une Guinsoo chargée sur la vague. Le second scénario accorde la vitesse d’attaque complète dès le départ, avec zéro charge fantôme. Les autres cumuls restent inchangés. Le modèle garde les durées de l’ultime fournies par le patch et ne simule pas leurs prolongations après élimination.

## Tristana et Sivir

Les extractions historiques du dépôt couvrent six champions. Deux fiches manuelles complètent uniquement le calcul du radar 16.24, qui correspond aux notes de jeu 26.24. Aucun effet de patch n’est calculé pour ces fiches. Elles ont des tests ciblés en TypeScript et restent à confronter au jeu et à un calcul indépendant.

| Profil | Ce que le moteur calcule | Hypothèses et limites |
| --- | --- | --- |
| Tristana | Vitesse du Q pendant sept secondes, préparation du E, cumul des impacts, explosion à quatre charges ou à quatre secondes, dégâts de zone | W et R réservés au déplacement. Pas de sbires ni d’explosion passive. Une charge non déclenchée ne passe pas à la cible suivante. |
| Sivir | Aller et retour du Q, relance du tir et vitesse du W, dégâts de zone, réduction des délais du Q et du W sous R | Retour du Q après 0,8 s, sans poursuivre une autre cible. En groupe, un rebond par cible secondaire proche. Pas de trajectoire détaillée, de bouclier ni de déplacement de l’équipe. |

La préparation d’une attaque est approximée à 15 % du cycle pour Tristana et 12 % pour Sivir. Les profils utilisent le même trio de référence, Yun Tal, Navori et Lame d’infini, présent dans les listes de builds consultées pour [Tristana](https://lolvalue.com/lol-item-builder/tristana) et [Sivir](https://lolvalue.com/lol-item-builder/sivir). Le second repère est fixé à Yun Tal, Dominik et Percepteur. Les deux repères suivent les mêmes règles de budget, d’optimisation et de tirage que les alternatives.

### Données consultées

- Statistiques de base, progression et délais de [Tristana](https://kpm.gg/lol/wiki/champions/tristana) et [Sivir](https://kpm.gg/lol/wiki/champions/sivir).
- Notes Riot [26.1](https://www.leagueoflegends.com/en-sg/news/game-updates/patch-26-1-notes/) pour les ratios de dégâts et de critique, [26.8](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-8-notes/) pour les ratios de puissance et [26.21](https://www.leagueoflegends.com/en-us/news/game-updates/league-of-legends-patch-26-21-notes/) pour la vitesse du Q de Tristana.
- Déclenchements et interactions de [Charge explosive](https://wiki.leagueoflegends.com/en-us/Tristana) et des [compétences de Sivir](https://wiki.leagueoflegends.com/en-us/Sivir). Les chiffres du patch priment sur les descriptions plus anciennes.

## Sélection et contrôle

Le premier tri essaie les remplacements d’un seul objet et retient les temps de mise à mort les plus courts. Les finalistes sont ensuite classés sur 120 tirages par situation selon la moyenne géométrique des DPS, à poids égal entre les familles. Les 400 tirages de contrôle par situation utilisent des graines distinctes. Les mêmes scénarios et les mêmes choix de modélisation subsistent. La séparation des tirages ne suffit donc pas à valider un gain en partie.

Le radar peut retenir un candidat très fragile ou moins bon que sa référence dans plusieurs situations. Lire aussi le pire cas, la survie, la montée en puissance et les éventuels effets manquants. Les scénarios particuliers du rapport Vayne ne participent pas à la sélection.
