[Recherche](README.md) · [Reprise avec Premix](premix.md) · [Mesures de latence](latency.md) · [Critères de qualification](../../bench/QUALIFICATION.md)

# Sillage après Premix, sur un seul serveur

**Note de recherche du 16 décembre 2026.** L’essai commence sur une seule copie du modèle, appelée réplique. Le même groupe de GPU lit les prompts (prefill) et génère les réponses (decode). On conserve le parallélisme local du modèle. L’essai ne requiert ni séparation du prefill et du decode, ni InfiniBand, ni échange de cache entre serveurs. Seul le matériel effectivement disponible compte.

**Ma recommandation est de tester d’abord les idées de Premix et de VelServe sur les mêmes conversations.** Premix aide à réduire le travail à refaire. VelServe aide à décider quelle part du travail restant peut passer maintenant, pendant que les autres utilisateurs attendent leur prochain token. On peut tester ces décisions séparément.

## Le moment où les deux idées se rejoignent

Un agent revient avec le résultat d’un outil. Le moteur reconnaît les 56 000 premiers tokens de son prompt de 60 000. Le dernier état complet disponible permet une reprise à 40 000. Deux autres personnes lisent déjà une réponse en streaming.

```text
Prompt de 60 000 tokens · chaque carré représente 4 000 tokens

■ ■ ■ ■ ■ ■ ■ ■ ■ ■   ▧ ▧ ▧ ▧   □
     40 000            16 000     4 000
     réutilisés        à refaire  nouveaux

                       20 000 tokens à traiter
```

Cette décomposition est arithmétique. Elle ne donne aucune durée. La [trace de reprise](../../rfc/0005-restart-traces.md) doit distinguer un état jamais produit, un état perdu et un point encore présent mais incompatible. [FlashStates](https://github.com/FutureMLS-Lab/FlashStates) traite notamment la création d’états aux bonnes positions. [Premix, §3–4](https://arxiv.org/html/2612.17776v1) relie les objets indispensables à chaque reprise et le coût de leur perte. Même avec une reprise parfaite à 56 000, les 4 000 nouveaux tokens demandent du calcul.

**Où placer ce calcul ?** À chaque tour du GPU, les réponses en cours ont besoin de progresser. Si on leur ajoute un trop gros morceau du prompt, toute personne qui attend le résultat de ce tour subit le retard. Si les morceaux sont toujours minuscules, le nouvel arrivant attend longtemps son premier token.

| Décision à prendre sur cette réplique | Information utilisée | Ce que le client peut constater |
| --- | --- | --- |
| Où reprendre le calcul de l’agent ? | États réellement utilisables sur chaque GPU | Moins d’historique à relire avant la première réponse |
| Quelle quantité de texte introduire au prochain tour ? | Durée observée des lots comparables et dépassements récents | Pauses plus courtes pendant les réponses en cours |
| Qui peut commencer maintenant ? | Travail restant et attente déjà subie | Délai du premier token des nouveaux prompts, y compris les plus longs |

Ce sont les effets recherchés. Aucun gain de Sillage sur GPU n’a encore été mesuré.

## Comment tester VelServe sur une réplique

Les auteurs séparent deux expériences.

- **Calcul partagé.** Le [tableau C.1](https://arxiv.org/html/2611.18392v1#A3.T1) décrit un **H100 NVL de 94 Go** avec vLLM 0.30.0. Les deux phases se partagent cet accélérateur.
- **Calcul séparé.** L’[annexe K](https://arxiv.org/html/2611.18392v1#A11) décrit un autre montage sur un seul serveur équipé de huit RTX PRO 6000 reliées par PCIe, avec quatre GPU par phase et transport du cache par NIXL.

Le premier montage suffit pour étudier le risque de pause. Le second ne fait pas partie du premier essai AIPC.

L’expérience décisive est la [figure 9, Qwen3-8B, charge mixte](https://arxiv.org/html/2611.18392v1#S4.F9). Les auteurs ont changé l’ordre des prompts et le budget de calcul, d’abord séparément puis ensemble. L’ordre seul ou le budget seul plafonnent à 66 % de requêtes conformes. Ensemble, ils dépassent 90 % sur les charges étudiées. Leur contrat combine une échéance du premier token liée à la longueur du prompt et un 99ᵉ percentile des intervalles entre tokens limité à 150 ms pour chaque requête. Les auteurs ont répété cette comparaison avec deux graines aléatoires. Le seuil de 150 ms appartient à leur expérimentation. Dans la [spec AIPC](latency.md), les valeurs de 19 et 26 ms demandent des définitions distinctes. Un p95 global et le p99 de chaque réponse répondent à deux questions différentes.

**Vérification du 28 décembre.** La [lecture détaillée de VelServe](velserve.md) distingue les quatre points de la figure 9 du premier passage sous 90 %. Le tableau H.1 donne 87,3 % à 1,6 requête/s, une charge absente de la figure 9. Sur 40 minutes à 1 requête/s, [le tableau I.2](https://arxiv.org/html/2611.18392v1#A9.T2) donne 96,6 % de réussite globale, mais seulement 66,4 % pour les prompts de 64 000 tokens ou plus. Mesurer séparément la file de ces prompts, les abandons et les expirations. Les tableaux D.1 et D.2 donnent des capacités incompatibles pour deux modèles avec une limite sur chaque pause.

### Comment isoler le gain face à vLLM et SGLang

1. **Isoler le symptôme.** Lancer des réponses en streaming, puis faire arriver des prompts longs pendant la génération. Comparer à une série témoin où les réponses avancent seules. Horodater le début et la fin des itérations, la quantité de prompt admise, les émissions du serveur et les fragments reçus par le client. Si les pauses apparaissent seulement après la sortie du moteur, examiner Conduit, le transport et la mise en tampon.
2. **Régler les moteurs existants.** Les [contrôles revus le 28 décembre](velserve.md#which-existing-controls-should-sillage-beat) couvrent vLLM 0.36.0 et SGLang 1.0.1 sous KServe. Pour reproduire la comparaison initiale, dans [vLLM 0.35.0](https://docs.vllm.ai/en/v0.35.0/configuration/optimization/), varier `max_num_batched_tokens` puis le [plafond par prompt long et sa variante adaptative](https://github.com/vllm-project/vllm/blob/v0.35.0/vllm/config/scheduler.py#L104-L116). Dans [SGLang 1.0.0](https://github.com/sgl-project/sglang/blob/v1.0.0/docs/docs/advanced_features/server_arguments.mdx), varier `--chunked-prefill-size` et tester `--enable-mixed-chunk` si compatible. Le réglage `--enable-dynamic-chunking` vise le parallélisme en pipeline. Les deux moteurs n’attribuent pas le même sens à un même nombre de tokens.
3. **Isoler les deux décisions.** Figer le meilleur réglage éligible sur une série de calibration. Sur une autre série, reproduire les quatre variantes ci-dessous, à politique de cache constante. Commencer sans décodage spéculatif.

| Variante | Ordre des prompts | Taille des morceaux | Ce que révèle la comparaison |
| --- | --- | --- | --- |
| A | Référence réglée | Référence réglée | Point de départ |
| B | Identique à A | Marge calculée sur les dépassements observés | Les pauses diminuent-elles à ordre inchangé ? |
| C | Prompts courts d’abord, avec limite d’attente des longs | Identique à A | Le premier token arrive-t-il plus vite pour les nouveaux clients ? |
| D | Comme C | Comme B | Les deux objectifs restent-ils satisfaits ensemble ? |

La limite d’attente est une précaution proposée pour Sillage. Mesurer aussi l’âge de la requête la plus ancienne. Pour B et D, sélectionner une taille réellement disponible dans le moteur, garder une marge pour les tours anormalement lents et réduire le travail facultatif si la génération seule consomme déjà le budget. La [politique de latence](latency.md) précise les cas où le dernier morceau est très court ou les durées augmentent par paliers.

**Contrôle du mécanisme.** Comparer B à A et D à C pour isoler la taille des morceaux. Comparer C à A et D à B pour isoler l’ordre. Si le premier token des nouveaux prompts régresse, une meilleure fluidité des réponses en cours ne suffit pas à valider le changement.

**Puis isoler l’effet du cache.** Avec l’ordre et la taille retenus, activer puis retirer la règle locale de conservation des états. Répéter avec le réglage de référence. Suivre les tokens historiques recalculés, le temps du décideur et le nombre de conversations terminées. Une politique de cache qui réduit le recalcul peut aussi rendre les gros morceaux moins fréquents. Les gains des deux études ne s’additionnent pas.

## Les autres publications à retenir selon le diagnostic

### La file continue de grossir après un pic de trafic

[Bursts That Outlast Themselves, §6](https://arxiv.org/html/2611.13412v1#S6). Sur sept essais appariés déjà dégradés, Qwen3-8B, vLLM 0.20 et MI300X, limiter les nouvelles admissions rétablit le taux de réutilisation dans un cas sur sept. Suspendre aussi des sessions entre deux tours réussit dans les sept, avec un plafond simple comme avec un budget mémoire.

**Essai local.** Comparer d’abord le nombre de sessions actives, puis les octets uniques nécessaires aux reprises par GPU. Garder les sessions suspendues dans le décompte et mesurer le temps de retour à la normale. En cas d’équivalence, choisir le plafond simple.

### La spéculation ralentit une partie des réponses

[Cadence](https://arxiv.org/html/2612.04294v1) limite le retard que chaque requête peut subir pendant une vérification partagée. [BudgetSpec](https://arxiv.org/html/2612.17739v1) montre sur A100 que passer de 512 à 513 positions peut changer de graphe et allonger un tour de 16,65 %.

**Essai local.** Comparer sans spéculation, avec [vérification adaptative vLLM](https://docs.vllm.ai/en/v0.35.0/features/speculative_decoding/adaptive_verification/) et avec [SGLang adaptatif](https://github.com/sgl-project/sglang/blob/v1.0.0/docs/docs/advanced_features/adaptive_speculative_decoding.mdx) lorsque le même modèle auxiliaire est accepté. Tester ensuite une limite de retard par requête aux paliers mesurés localement. Écarter la variante si son coût mémoire réduit le nombre de sessions conformes.

### Un noyau rapide à forte charge pénalise les petits lots

[Together Compiler, §5.2](https://arxiv.org/html/2611.14681v1#S5.SS2). Sur Kimi K3, la projection descendante persistante du MoE apporte 2,8 à 5 % à une concurrence de 22 à 78 et perd 6,6 % à huit requêtes.

**Essai local.** Garder le noyau de référence et une variante spécialisée. Mesurer par modèle, GPU, forme du lot et distribution du travail entre experts. Repasser les variantes retenues sur le service complet. Si un noyau unique fait aussi bien, éliminer le sélecteur.

### Sur MI355X, le calcul de l’attention ralentit la lecture du prompt

[ZYFA](https://arxiv.org/html/2611.07496v1) et son [code](https://github.com/Zyphra/zyfa) ciblent la dimension de tête 128 et la forme MLA 192/128 de DeepSeek-V2.

**Essai local.** Comparer à AITER sur les activations réelles des couches compatibles. Vérifier la précision, les sorties et le temps du prompt entier. La présence du nom DeepSeek dans le catalogue ne suffit pas à établir la compatibilité.

### L’arrivée d’un modèle impose de modifier l’ordonnanceur

[InferGen, §8](https://arxiv.org/html/2612.18018v1#S8) déduit un plan de calcul incrémental du modèle. Sur 18 couples modèle et charge déjà pris en charge, le débit moyen géométrique vaut 1,00 fois celui de vLLM 0.32 natif.

**Essai local.** Produire hors ligne le descriptif des états et des dépendances. Vérifier reprise, bifurcation et annulation sur une révision tenue à l’écart. Mesurer le temps d’intégration et les modifications de l’ordonnanceur.

## Le signal qui manque dans le résumé du benchmark

Dans la révision `54601f0` de `llm-inference-benchmark`, l’arrêt anticipé utilise les p50 et p95 de latence entre tokens du palier de concurrence (`early_stop.py`, lignes 141 à 144). La projection en base conserve aussi un p99 agrégé (`database.py`, lignes 1581 à 1602 et 1792 à 1794). Ces deux fichiers se trouvent dans `apps/engine/domains/benchmarks/`. À eux seuls, ces résumés ne permettent pas de reproduire la figure 9 de VelServe.

Pour chaque tentative, conserver sans texte les horodatages du premier contenu et des émissions suivantes, le nombre de tokens identifiables, la classe de service et l’issue. Puis procéder dans cet ordre.

1. Pour chaque réponse, calculer son p99 des intervalles et son plus long silence. Si plusieurs tokens arrivent ensemble, conserver le temps entre fragments et marquer le temps par token comme inconnu. Indiquer séparément les réponses trop courtes pour observer un intervalle.
2. Pour la même réponse, vérifier le délai du premier contenu et le critère de fluidité convenu. Rendre visibles les réponses incomplètes, les données manquantes et les échecs.
3. Rapporter combien de requêtes satisfont les deux critères parmi toutes les tentatives proposées. Séparer chaque classe, puis comparer les variantes à arrivées et budget mémoire égaux.

Le signal utile pour l’équipe est la proportion de réponses qui ont commencé vite **et** sont restées fluides. Deux percentiles globaux ne disent pas si les mêmes requêtes ont satisfait les deux exigences.

## Comment trancher pour Sillage

La première décision relève du [gestionnaire d’état](../../runtime/lib/state/restart-sets.md). La [politique de lot](../../runtime/lib/policy/joint-step.md) décide ensuite de la place accordée au prompt et à la vérification. Le [fournisseur de calcul](../../bench/change-cost.md) peut changer de noyau sans redéfinir la validité d’une reprise. Cette séparation permet d’essayer un papier à la fois et de retirer une variante qui régresse.

Pour les quatre familles, conserver les [cas de reprise distincts](../../bench/restore-study.md) de GLM, Qwen, DeepSeek et Mistral. Fixer la révision des poids, les entrées, la précision, le budget mémoire, le nombre de GPU, les arrivées et les silences des outils. Vérifier la réponse contre une exécution à froid avant de chronométrer. Séparer chaque matériel disponible et laisser les autres résultats ouverts.

Utiliser le [pont vers llm-inference-benchmark](../../rfc/0002-benchmark-admission.md) sur la route directe, puis par Conduit sur `/v1/chat/completions`. Distinguer les pauses entre fragments visibles et celles entre tokens identifiables. Publier l’attente du premier token, les plus longues pauses par réponse, les abandons et les requêtes encore en file. Pour les agents, compter les sessions correctes de 19 tours qui respectent les objectifs par heure-GPU allouée, en incluant les GPU auxiliaires. Pour le trafic mixte, retenir la charge stable qui respecte chaque classe de service.

**Décision.** Conserver une extension de vLLM ou de SGLang si elle suffit. Un moteur C++23 dédié devient défendable si la combinaison de décisions locales apporte un avantage reproductible face aux deux moteurs réglés et à leurs extensions, à qualité et ressources comparables. Les [seuils proposés](../../bench/QUALIFICATION.md) restent à valider sur l’infrastructure.
