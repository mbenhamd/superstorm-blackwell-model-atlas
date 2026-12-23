# Security policy

## Signaler une vulnérabilité

Ne pas ouvrir d’issue publique pour une vulnérabilité. Utiliser le canal privé
du mainteneur du dépôt (avis de sécurité privé) et inclure : version ou SHA
concerné, commande reproductible, résultat observé et impact estimé.

## Secrets et données

- Aucun secret, jeton, mot de passe, adresse de nœud ou identifiant client
  n’est commité.
- Les valeurs sensibles sont injectées par variables d’environnement ou par un
  fichier `.env` local ignoré par Git.
- Les résultats bruts, les paquets de transfert et les journaux de mesure
  restent hors Git.
- Les exemples partagés utilisent des valeurs synthétiques.

## Périmètre

L’outil s’exécute localement et ne joint un endpoint d’inférence que lorsque
l’opérateur le configure. Les versions supportées sont la branche principale et
le dernier commit dont les tests du socle passent.
