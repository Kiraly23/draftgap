# Lot 3 · Choisir en mode Express

La première carte reprend le conseil du mode actif, avec tes contraintes de draft. **Choix proches** signifie que les données ne départagent pas clairement au moins deux champions. **Avantage net** exige que le conseil devance chacun des autres choix comparables du rôle au-delà de deux erreurs standard. Une seule option ou une comparaison impossible ont leur propre libellé.

Express cherche ensuite jusqu’à deux alternatives dans **tous** les choix proches du meilleur score. Il compare chaque candidat au conseil réellement affiché, sur les mêmes hypothèses de rôles. Il écarte les candidats qui perdent plus de 1,5 point de victoire estimée par rapport à ce conseil. Ce seuil reprend le plafond de maîtrise comme garde-fou d’affichage.

## Quand changer de champion

- **Blind plus sûr** apparaît quand la voie adverse est encore entièrement libre et que le conseil a un contre crédible. L’alternative doit être moins exposée, changer de catégorie et conserver au moins 0,4 point d’avance dans le scénario défavorable. Pour chaque rôle adverse de la voie, on prend la moyenne des 20 % de réponses les plus difficiles, pondérées par leur probabilité après les bans. Les deux champions doivent être suffisamment joués et avoir des matchups observés pour au moins 90 % de la probabilité des réponses de chaque rôle.
- **Contre-pick** vise un adversaire déjà présent. Un matchup clairement négatif doit devenir clairement positif contre ce même champion au même poste. Les deux signes doivent dépasser deux erreurs standard. En botlane, la somme des effets des matchups connus contre l’ADC et le support doit aussi s’améliorer.
- **Pour la compo** privilégie la résolution d’une alerte sans en ajouter une autre. Dès quatre champions, choix proposé compris, le moteur regarde la première ligne et le déséquilibre des dégâts. Pour les dégâts, la part dominante doit aussi baisser d’au moins cinq points. À cinq champions il détecte également une équipe entièrement au corps à corps. Une synergie peut justifier une carte dès le premier allié si elle est positive et meilleure que celle du conseil au-delà de deux erreurs standard. Les arguments d’équipe et les adversaires nommés sur la voie demandent une attribution des rôles probable à au moins 80 %.

Un même champion peut réunir les deux avantages sur une carte. Quand aucune alternative n’apporte un avantage assez clair, la première carte reste seule. **Comparer** donne toujours accès aux autres choix autorisés. **Détails** conserve les plans B si le premier choix devient indisponible.

Les pourcentages arrondis proviennent du moteur habituel. Les critères ci-dessus sélectionnent les cartes sans ajouter de points au score. Les seuils restent des choix de conception à évaluer en partie réelle. Les essais sur données simulées vérifient la logique de sélection et ne mesurent aucun gain de victoires.
