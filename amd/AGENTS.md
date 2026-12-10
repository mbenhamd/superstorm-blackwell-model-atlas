# Publication des guides AMD

Ces règles s’appliquent aussi aux liens, aux entrées du registre de sources, aux titres de branches, aux messages de commit et aux descriptions de PR.

- Publier des procédures réécrites, des exemples avec des variables et des références accessibles publiquement. Relire les ajouts pour retirer toute identité de client ou de personne, affiliation, adresse, contact, nom de machine, identifiant d’allocation, fenêtre d’accès et lien d’invitation.
- Conserver les modalités d’accès dans `@instructions_importants.md` sur le poste de travail. Utiliser le trousseau pour les secrets et le répertoire SSH privé pour les clés. Les documents reçus, transcriptions, commandes avec valeurs réelles, journaux et exports restent hors du dépôt.
- Le seul fichier de clé publiable ici est `aac-benchmark.pub`. En cas de renouvellement demandé, vérifier le format OpenSSH public et l’empreinte avant de le remplacer.
- Avant chaque commit, examiner `git diff --cached --name-status` et le contenu de `git diff --cached`. Avant chaque push, relire **tous** les commits sortants, fichiers et messages compris. Sur une branche avec suivi, utiliser `git log -p @{upstream}..HEAD`. Pour une nouvelle branche, partir de la branche distante de base.
- Le fichier `.gitignore` de ce dossier autorise des chemins précis. Pour ajouter un guide, relire son contenu puis autoriser son chemin explicitement. Ne jamais forcer l’ajout d’un fichier local. Les données d’exécution et les mesures brutes appartiennent au dépôt d’exécution.
