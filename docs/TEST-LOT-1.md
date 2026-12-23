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

1. Client League ouvert, au menu : Réglages, puis **Diagnostic**. La liste doit
   être « complète » ou « le client refuse d'aller plus loin ».
2. Attendre dans le menu que « rôle pas encore lu » disparaisse : chaque partie
   est lue en entier, soit plusieurs minutes pour quelques centaines.
3. Comparer le nombre par file et par rôle avec ce que montre le client.
4. En sélection des champions : « Remettre la fluidité à zéro », faire la draft,
   puis « Refaire le diagnostic ». Comparer les trois modes.
5. Se connecter à un second compte : les nombres doivent changer du tout au
   tout, puis revenir à l'identique avec le premier.

« Copier » donne le rapport en texte, sans pseudo ni identifiant.

La version de test démarre vide. La question sur les anciennes données sans
compte n'y apparaît donc pas ; elle a été vérifiée avec des données inventées.
