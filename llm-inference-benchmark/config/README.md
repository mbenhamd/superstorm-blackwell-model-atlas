# Configuration gelée du banc

Ce répertoire contient les deux fichiers de configuration partagés par tous
les runs. Ils sont copiés tels quels dans le dossier d'un run pour que la
mesure reste reproductible et auditable.

- `guidellm_settings.yml` : schéma `spec` de GuideLLM 0.8.1 (profil
  concurrent, backend OpenAI HTTP, grille de débit, contraintes, métriques).
  La cible, le modèle, le jeu de données et les surcharges propres à un
  workload sont injectés par le moteur ; ils ne figurent jamais ici.
- `datasets.yml` : registre des douze workloads déclarés. Chaque entrée
  décrit une forme synthétique (`dataset_config`) ou un fichier épinglé par
  SHA-256 (`file_dataset`), avec ses surcharges GuideLLM et son drapeau de
  sélection par défaut.
- `system_metadata/manual/system_metadata.yml` : déclaration manuelle de
  secours pour un endpoint déjà prêt. C'est un exemple générique, sans secret
  ni identité d'opérateur ; l'opérateur le remplace ou fournit un manifeste
  de déploiement.

Les empreintes de `datasets.yml` sont des épingles de contenu. Une
reconstruction déterministe qui produit une autre empreinte est refusée
(`DatasetDriftError`) au lieu d'être silencieusement acceptée. Les caches de
sources distantes vivent sous `datasets/cache`, hors des dossiers de run.
