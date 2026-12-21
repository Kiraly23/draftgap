# DraftGap 3.13.0 · Relais pour Claude Code et Codex

Branche de travail `codex/draftgap-3.13.0` issue de `feat/pickrate-banrate-kda-elo-filter` au commit `590f2f0`. La branche historique `main` est divergente. La comparaison utile part de `590f2f0`.

## État de la modification

- Les critères pour le bandeau « À prendre » sont dans `packages/core/src/draft/recommendation.ts`. Un banni ou un champion indisponible pour le joueur local ne peut gagner le départage. Le tableau peut toujours l’afficher.
- Le calcul compare les contributions des candidats sur les mêmes hypothèses de rôle et annule le bruit commun. Il suppose encore les contributions propres aux deux candidats indépendantes. Les effets de la draft générale et les poids globaux restent distincts de la personnalisation.
- L’objectif de départage se choisit pendant la draft. Les préférences existantes sont conservées. Pour les nouveaux profils, la maîtrise est privilégiée parmi les choix proches. Les favoris restent prioritaires.
- Le profil local ne modifie ni les calculs des adversaires ni ceux des autres rôles. La réponse simulée conserve l’ajustement du joueur. Les départs à 0 % ou 100 % et les cellules vides sont protégés.
- Le journal des matchs ajoute le contexte de calcul et permet un export local. Voir [le protocole de validation](../apps/backtest/README.md). Aucun poids issu de données synthétiques n’est appliqué.

## Contrôles effectués dans le cloud

Avec Node 24, transformation TypeScript par Babel et adaptateur des assertions Bun, 715 tests ont réussi. Un test du projet est marqué comme ignoré. Le fichier `packages/core/src/builds/data.test.ts` dépend de TanStack Query et n’a pas été exécuté dans cet environnement. Les treize nouveaux tests font partie du total. Les essais supplémentaires utilisent des données simulées et des dépendances d’interface remplacées en mémoire.

Le parcours simulé vérifie sept situations de sélection, une prédiction figée, son export, les huit modèles sur 60 observations et le rejet d’une partie trop ancienne sur 61. Le rendu SolidJS, la vérification des types et le client Windows restent à valider avec les dépendances natives. Aucun test sur un historique réel, aucune publication et aucun tag de version.

## Revue locale suggérée

Utiliser une copie de travail propre. Préserver les modifications locales. Depuis la racine du dépôt, contrôler les différences avec la base, puis exécuter les vérifications disponibles.

```sh
git diff --stat 590f2f0...HEAD
bun install --frozen-lockfile
bun run typecheck
bun test packages/core/src apps/backtest/src
bun run --filter @draftgap/frontend build
bun run --filter @draftgap/frontend lint
```

Sur Windows, vérifier aussi les points suivants.

1. En sélection réelle, bannir le meilleur choix et garder les bannis visibles. Vérifier le bandeau, les clics et le filtre de rôle.
2. Basculer entre maîtrise, score prudent et apprentissage. Vérifier la persistance et les profils existants. Activer les statistiques personnelles et vérifier la stabilité du classement adverse.
3. Vérifier avec le client League que l’identifiant de la sélection correspond à celui du match. Quand il diffère, le conseil est omis pour éviter de rattacher une sélection à la mauvaise partie.
4. Après le match, vérifier l’export dans Analyse. Garder les historiques et les clés hors du dépôt. Les versions antérieures n’ont pas les nouvelles données nécessaires au backtest.

## Retour de revue

Ajouter ici le commit testé, les commandes réellement exécutées, leurs résultats et les cas qui restent à reproduire. Une autre session peut reprendre la revue dès que ces notes sont poussées sur GitHub. Les deux assistants ne se synchronisent pas en continu.
