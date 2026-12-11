# Du cache de modèles au premier appel d’inférence

Pour préparer une comparaison par modèle, voir les [recettes MI355X pour vLLM, SGLang, ATOM et les modèles Mistral](mi355x.md).

## Identifier exactement ce que le moteur chargera

Sur l’hôte de calcul, inspecter le cache indiqué par le fournisseur. Un cache Hugging Face contient généralement un dossier `models--éditeur--modèle`, des `blobs` et des `snapshots/<révision>`. Les fichiers d’une révision peuvent être des liens vers les blobs. Monter l’ensemble du cache à un chemin cohérent dans le conteneur évite de casser ces liens. Relever la révision des poids et du tokenizer, le format de quantification et la présence de tous les shards. Partir d’un modèle déjà disponible évite un transfert si son identité convient à la comparaison. [Disposition du cache Hugging Face](https://huggingface.co/docs/huggingface_hub/guides/manage-cache)

Pour ajouter un modèle, vérifier la capacité et la durée de conservation du volume qui héberge réellement le cache. Sur une installation AIM où `/opt/aim-cache/hub` existe et contient déjà `models--…`, c’est ce répertoire qu’il faut donner à `--cache-dir`. Un volume scratch et le stockage des images Docker peuvent se trouver sur deux autres montages. Définir les trois variables ci-dessous à partir du dépôt de modèles choisi. Commencer par une estimation si la version locale de `hf download --help` propose `--dry-run`.

```bash
hf download "${MODEL_ID:?dépôt du modèle}" --revision "${MODEL_REVISION:?commit du modèle}" \
  --cache-dir "${HUB_CACHE:?répertoire de cache autorisé}"
```

Pour un modèle à accès restreint, accepter sa licence et utiliser un jeton personnel de lecture. Sur un compte partagé, injecter le secret pour la seule commande qui en a besoin, via le mécanisme de secrets approuvé. Les blobs peuvent occuper bien plus d’espace après une copie qui suit tous les liens. [CLI Hugging Face](https://huggingface.co/docs/huggingface_hub/guides/cli)

## Choisir une configuration de référence

| Choix | Comment identifier la configuration | Quand l’utiliser |
| --- | --- | --- |
| AMD Inference Microservice (AIM) | Inspecter l’image publiée pour le modèle, `list-profiles` puis `dry-run` avec les GPU réellement attribués. Relever l’ID du profil, le moteur, la précision, le nombre de GPU et la commande rendue. | Obtenir un point de départ fourni par AMD quand un profil correspond exactement à la carte et au modèle. |
| vLLM dans une image ROCm | Relever l’image par digest, la version de vLLM dans cette image, la révision montée et les options de `vllm serve --help`. | Modifier une variable à la fois, étudier un modèle hors catalogue AIM ou expliquer un écart avec un profil. |

Un profil AIM peut lui-même sélectionner vLLM. Comparer alors **deux configurations du même moteur**. `AIM_METRIC` permet d’explorer latence ou débit, `AIM_PRECISION` filtre les profils, `AIM_PROFILE_ID` en fixe un. Vérifier les variables de comptage des accélérateurs, de port et les commandes de téléchargement dans l’aide de l’image précise. Un profil simulé ou une commande affichée par `dry-run` ne prouve pas qu’un serveur est prêt. [Découverte des profils AIM](https://enterprise-ai.docs.amd.com/en/latest/aims/guides/deployment-guide.html) · [Paramètres AIM](https://enterprise-ai.docs.amd.com/en/latest/aim-engine/reference/environment-variables.html)

## Vérifier l’API avant de mesurer

Au laboratoire, le service de l’image peut être vérifié via un tunnel SSH. Avec le réseau bridge de Docker, publier le port **uniquement sur la boucle locale de l’hôte**, par exemple `-p 127.0.0.1:8000:8000`. Dans le conteneur, le serveur doit écouter sur une interface accessible au bridge. Vérifier le port interne et la configuration du modèle dans les journaux de démarrage. [Démarrage vLLM](https://docs.vllm.ai/en/stable/getting_started/quickstart/)

Depuis le poste local, une fois le [tunnel ouvert](../acces/README.md), relever l’ID exact renvoyé par `/v1/models`. Pour un modèle de dialogue doté d’un gabarit de chat, remplacer `ID_RENVOYE` ci-dessous par cette valeur. Le premier appel vérifie ensemble le routage, la tokenisation et la génération.

```bash
curl --fail-with-body --show-error http://127.0.0.1:18000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"ID_RENVOYE","messages":[{"role":"user","content":"Réponds par un seul mot."}],"max_tokens":8,"temperature":0}'
```

## Répartir les GPU et les ports

Un modèle qui tient sur une carte peut être répliqué pour servir plusieurs demandes indépendantes. Le parallélisme tensoriel (TP) répartit un modèle sur plusieurs GPU, libère de la mémoire par rang et ajoute des communications à chaque étape. Comparer les deux à allocation totale égale, avec la longueur de contexte et la concurrence prévues.

Exemple de placement sur quatre cartes attribuées : deux instances en TP2, chacune avec deux cartes distinctes et un port hôte différent. Exposer les périphériques au niveau du conteneur puis vérifier leur **numérotation à l’intérieur** avant de régler le moteur. Dans la recette AMD pour vLLM sur ROCm, `CUDA_VISIBLE_DEVICES` sélectionne les GPU et `HIP_VISIBLE_DEVICES` reste non défini. Dans AIM, un nombre d’accélérateurs fixe une quantité, pas leurs identités. Vérifier la correspondance avec AMD SMI et les journaux de chaque instance. [Optimisation vLLM sur ROCm](https://rocm.docs.amd.com/projects/ai-ecosystem/en/latest/optimization/vllm-v1-optimization.html)

Pour le déploiement de l’atlas, **KServe** porte le service avec **vLLM ou SGLang** comme moteur. Qualifier la version KServe installée, la ressource et le runtime effectivement utilisés, l’image ROCm, les GPU affectés, les volumes, les sondes et la route. Un nœud Docker isolé permet d’étudier le moteur. Une conclusion sur le service exige une mesure à travers cette route KServe. [Cadre de déploiement](../../frameworks/DECISION.md)

<!-- evidence: AAC-AIM AAC-AIM-ENV AAC-HF-CACHE AAC-HF-CLI AAC-VLLM-API AAC-VLLM-ROCM -->
