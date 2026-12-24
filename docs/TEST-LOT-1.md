# Essayer le lot 1 avec le vrai client

Une version de test, « DraftGap Test », tourne à côté de l'application
installée. Ses données sont à part : elle ne lit ni ne change celles de
DraftGap. Rien n'est installé, publié ni envoyé.

## Construire (deux à trois minutes, hors partie)

```powershell
bun run --cwd apps/frontend tauri-test
```

Le programme est `apps/frontend/src-tauri/target/release/DraftGapTest.exe`.
Il n'a pas l'enregistreur de parties (FFmpeg n'est pas fourni avec).

## Contrôles

1. Client League ouvert, au menu : Réglages, puis **Diagnostic**. La ligne
   « Liste » dit pourquoi la lecture s'est arrêtée : vraie fin, refus du client,
   mêmes parties redonnées, limite de stockage ou erreur. « Redonne toujours les
   mêmes parties » est la réponse normale du client actuel.
2. Attendre dans le menu que « rôle pas encore lu » disparaisse : chaque partie
   est lue en entier, soit plusieurs minutes pour quelques centaines.
3. Comparer le nombre par file et par rôle avec ce que montre le client.
4. Faire une draft, puis « Refaire le diagnostic » : la fluidité se mesure toute
   seule, moment par moment, et se garde d'un lancement à l'autre. Comparer les
   trois modes avec la draft : les limites (favoris, Nuzlocke, bans, champions
   possédés) sont les mêmes.
5. Se connecter à un second compte : les nombres doivent changer du tout au
   tout, puis revenir à l'identique avec le premier.

« Copier » donne le rapport en texte, sans pseudo ni identifiant.

La version de test démarre vide. La question sur les anciennes données sans
compte n'y apparaît donc pas ; elle a été vérifiée avec des données inventées.
