# Demander des MI355X dans Plexus

Plexus attribue des GPU à un **workload**. Le modèle et le nombre de cartes affichés sur un formulaire décrivent la demande. L’état du workload puis l’inventaire dans son conteneur permettent de vérifier ce qui a réellement été attribué. [Tableau de bord AAC](https://aac.amd.com/dashboard)

1. **Vérifier la file.** Dans **Queues**, vérifier qu’une file a été attribuée. Si la liste est vide, demander au sponsor d’attribuer une file adaptée. Le démarrage dépend des ressources compatibles et du budget autorisé. [Files attribuées](https://aac.amd.com/help/users/check-queues-assigned/)
2. **Choisir une application interactive.** Dans **Dashboard → Quick Launch Applications**, ouvrir **Details** sur la carte vLLM, SGLang ou PyTorch appropriée. Pour un contrôle de visibilité avec PyTorch, choisir une application qui l’embarque. Pour tester une API vLLM, choisir l’application de ce moteur. Vérifier l’image et ses prérequis.
3. **Demander les ressources.** Pour un exemple à huit cartes sur le même nœud, sélectionner **AMD accelerator → MI355X**, **Num. nodes → 1**, **Num. accelerators → 8** et la durée voulue. Vérifier les valeurs avant **Launch**. Le parcours **New workload** permet aussi de spécifier les entrées, les ressources et la file avant soumission. [Lancement depuis le tableau de bord](https://aac.amd.com/help/workload/one-click-workload/)
4. **Attendre l’attribution.** Dans **Workloads**, ouvrir le workload soumis. **Pending** signifie qu’il attend encore des ressources. Quand il passe à **Running**, ouvrir **Service Terminal** dans ses détails, ou **Interactive Endpoints → Connect** pour les paramètres SSH propres au workload. Garder les données de connexion dans l’espace privé. [Connexion à un workload](https://aac.amd.com/help/workload/ssh-connect-workload/)
5. **Compter les cartes depuis ce terminal.** Si l’application fournit AMD SMI, exécuter `amd-smi list`. Dans une image PyTorch ROCm, le contrôle suivant affiche la version HIP et le nombre de GPU logiques accessibles :

   ```bash
   python -c 'import torch; print("HIP", torch.version.hip, "GPU visibles", torch.cuda.device_count())'
   ```

Si le nombre diffère de la demande, comparer les ressources du workload, les partitions et les périphériques transmis à l’image. Une session SSH ouverte sur une autre machine peut fonctionner indépendamment de ce workload. [Vérifications matériel et conteneur](../materiel/README.md)

<!-- evidence: AAC-PLEXUS-QUEUES AAC-PLEXUS-LAUNCH AAC-PLEXUS-ENDPOINT AAC-PYTORCH-HIP -->
