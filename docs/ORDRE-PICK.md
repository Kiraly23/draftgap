# Lot 2d · Quand échanger son tour de pick

Après les bans, ouvre **Détails** sur ton rôle. La ligne « Échange de tour après les bans » compare ton premier choix à ce que tu pourrais jouer en attendant qu’un adversaire de ta voie révèle son champion. Elle ne modifie ni les scores, ni le classement, ni l’ordre de sélection dans le client.

- **Prends ton champion tôt** quand le risque de le perdre l’emporte.
- **Tu peux attendre** quand connaître le pick adverse vaut davantage. La ligne peut donner un exemple de réponse.
- **Pas d’avantage net** si les deux options restent proches. L’indication générale sur les rôles reste alors visible.
- **Garde la priorité** quand il ne reste qu’un champion dans ta sélection et qu’il a au moins 1 % de chances d’être pris dans le scénario simulé. Le message ne chiffre pas la valeur d’un remplaçant hors de ta sélection.

## Comment lire le calcul

La comparaison suppose que tu peux échanger ton tour avec un allié et voir **un** choix adverse pertinent. En botlane, ce peut être l’ADC ou le support. Le modèle ne connaît ni les intentions des joueurs ni leur acceptation d’un échange. Il tient compte des bans connus. Il ne prédit pas de nouveaux bans.

1. Le moteur repart du conseil du mode actif. Les règles du pool, des favoris, du Nuzlocke et des champions possédés s’appliquent à tes choix. L’adversaire garde son propre ensemble de possibilités.
2. En choisissant maintenant, tu retires ton champion des réponses adverses. Les probabilités tiennent compte de la fréquence par rôle, des contres et de la paire en botlane.
3. En attendant, tu peux changer de champion ou perdre ton premier choix. Pour les 24 réponses les plus probables et pour la prise de ton champion, le moteur recalcule les matchups et le départage. Pour les autres réponses, il conserve ton champion avec son matchup actualisé. Leur poids reste dans la moyenne.
4. Si plusieurs rôles sont possibles, chaque répartition des rôles partage son poids entre les places encore ouvertes dans ta voie. Un champion flexible compte une seule fois. La dispersion de ses matchups augmente l’incertitude. Une voie déjà remplie n’apporte aucun gain à attendre dans cette hypothèse.
5. Pour changer volontairement de champion, l’écart doit dépasser deux erreurs standard et le choix actuel doit sortir du groupe que le moteur accepte de conserver. Un avantage déjà accessible avant la révélation ne compte pas comme un gain d’information.

L’écart de 0,4 point qui sépare un conseil net d’une égalité reprend le seuil utilisé pour les rôles. C’est une règle d’affichage. Les gains sont estimés à composition fixe, en ne changeant que le matchup des choix du joueur. Les plans B peuvent réévaluer toute la composition quand l’adversaire prend le champion. Les résultats restent à valider sur des drafts réelles.

## Vérification

Les tests de `packages/core/src/draft/pick-timing.test.ts` couvrent un contre fréquent, son ban, un premier choix convoité, les restrictions de sélection, les rôles déjà remplis et les incertitudes de rôle. Pour vérifier l’interface, comparer deux drafts à champion recommandé identique, l’une avec un contre fréquent encore ouvert et l’autre avec ce contre banni. Une recherche de champion ne doit pas changer le conseil. Dans le diagnostic de fluidité, le calcul est identifié par « ordre du pick ».
