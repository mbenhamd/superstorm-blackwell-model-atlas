# Notice

Ce dépôt construit un outil de mesure de l’inférence LLM. Il ne contient ni
poids de modèle, ni données de mesure brutes, ni identifiants d’exploitation.

## Composants tiers

Le socle s’appuie sur des composants publics, chacun sous sa propre licence :

- Python 3.13 et la bibliothèque standard ;
- `uv` pour la résolution et la synchronisation des dépendances ;
- `pytest` pour les tests ;
- `ruff` pour le lint et le formatage ;
- `ty` pour la vérification de types ;
- Go Task pour les cibles du `taskfile.yaml`.

Les étapes suivantes ajoutent d’autres dépendances publiques (FastAPI,
GuideLLM, pilotes PostgreSQL, chaîne web). Leur provenance et leur licence
sont vérifiées au moment de leur ajout.

## Actifs reconstitués

Le contrat 001 décrit une liste de fichiers issue d’un index de référence.
Lorsque le blob de référence n’est pas disponible, le fichier est reconstitué
à partir du contrat et signalé ici :

- `LICENSE` : texte MIT, mêmes titulaires que le dépôt atlas parent ;
- `pytest.ini` et les marqueurs `__init__.py` : contenu minimal conforme au
  contrat, sans blob de référence ;
- `.gitlab-ci.yml`, `.pre-commit-config.yaml`, `.dockerignore`, `SECURITY.md` :
  adaptations au nœud, sans fournisseur ni cible de déploiement.

Les données de mesure, les configurations de nœud et les identités
d’exploitation restent hors de ce dépôt.
