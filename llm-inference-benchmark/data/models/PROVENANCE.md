# Provenance des données modèles du tableau de bord

Les fichiers de ce dossier sont des copies de travail du catalogue d'atlas
Superstorm Blackwell, figées pour que le tableau de bord puisse afficher les
fiches modèles sans dépendre du dépôt atlas au moment de l’exécution.

## Révision source

- Dépôt source : `superstorm-blackwell-model-atlas`
- Commit source : `d03c703cec006f26d5d0b1a5d20c7102286e62bc` (catalogue du 20 novembre 2026)
- `models.json` : dérivé de `catalog/models.json` à cette révision ; les
  champs `readme_md` et `additional_readmes` embarquent le contenu des
  fichiers README copiés dans `readme/`.
- `dashboard_pins.json` : dérivé de `catalog/configurations.json` à la même
  révision. Une configuration candidate « baseline » est retenue par modèle ;
  à défaut, la première configuration candidate, puis la première disponible.
- Les 31 fichiers `readme/**` proviennent des chemins
  `huggingface/README.md` et `huggingface/additional/<hf_id>/README.md` du
  catalogue source. Trente sont copiés octet pour octet. Une exception est
  documentée ci-dessous : `qwen3-8-27b/README.md` a été normalisé de CRLF vers
  LF ; son contenu logique est identique, mais son empreinte diffère.

## Empreintes SHA-256

Le manifeste de fichiers de la révision de référence n’était pas disponible
dans le corpus de travail. Les empreintes ci-dessous ont donc été recalculées
sur les copies effectivement versionnées.

| Fichier | SHA-256 |
|---|---|
| `data/models/dashboard_pins.json` | `62aa0da51c94f9d9e0fffd3d207e7ff0c70bce89d5eb08ce3eea36921d5ad7b5` |
| `data/models/models.json` | `b549603684b23d98a7236b927566251f83615e5a022a14c8f39c6e4cea7f5d55` |
| `data/models/readme/deepseek-v4-1-flash-1017/README.md` | `b72b796e4f4c739eca5d0ad360a7679b39118ca7eb64891f7151a527b292c42a` |
| `data/models/readme/deepseek-v4-1-flash-1017/deepseek-ai--DeepSeek-V4.1-Flash--README.md` | `347c9db4e5506acb531cbc3b724407ab88e9af8781679152f0823d7bac16d251` |
| `data/models/readme/deepseek-v4-1-flash-1017/nvidia--DeepSeek-V4.1-Flash-1017-NVFP4--README.md` | `bd44536eedd91c803e81a06e72436dd4a2c3a34cd402b244014714a6e66f121f` |
| `data/models/readme/deepseek-v4-flash-0731/README.md` | `252acafdc9204d0dba3fde1b0a93d71cd1664a4ceadfe222b60117ed0ccc56ff` |
| `data/models/readme/deepseek-v4-flash-0731/nvidia--DeepSeek-V4-Flash-0731-NVFP4--README.md` | `145264414508fc648c0c8bc7d05a047cfbdc75e753c5395f49c93fb2e407e9a5` |
| `data/models/readme/gemma-4-31b-it/README.md` | `e209f5c435b1e66055bd6d7c29185103ae8d2027a03a96b359335154f206b82b` |
| `data/models/readme/gemma-4-31b-it/google--gemma-4-31B-it-assistant--README.md` | `85bc257e770a7765e7a4c9bb366597abab3aba9efe1606033a7baede39375be6` |
| `data/models/readme/glm-5-3/README.md` | `ed1c0a4563c437a32f8953d637a1db9bd831de1b24bd3062a5ace9e04340b1cf` |
| `data/models/readme/glm-5-3/nvidia--GLM-5.3-NVFP4--README.md` | `ad92e9748e5b307e01acf359ec59f9f47d0d2c69f6f3eb77822da32ee571058c` |
| `data/models/readme/glm-5-3-flash/README.md` | `e6c5d41400e28f5a89418a0d15b09b9c113314a7553d40d7d4a8a72fcdb87d02` |
| `data/models/readme/glm-5-3-flash/incoai--GLM-5.3-Flash-DFlash2--README.md` | `2014434d3e3639147d35d61259690d585e7820993180e7d579e3b796dddf5a31` |
| `data/models/readme/kimi-k3/Inferact--Kimi-K3-DSpark--README.md` | `4734eec1b55b5b40b4050512a029808aea117f24440dcaf27815efd1127a88dc` |
| `data/models/readme/kimi-k3/README.md` | `57de265b5842dfa465c6e73b368b0e15a89b8793b5450528dad577da202cc6fe` |
| `data/models/readme/kimi-k3/RadixArk--Kimi-K3-DSpark--README.md` | `22b64d04df857096a6fa0d2f1e7dbd40275973e999be9358a067211dec4bdf0a` |
| `data/models/readme/kimi-k3/modal-labs--Kimi-K3-DFlash--README.md` | `6924c345a25dc3360ca0a554469d59849378570eb6bfc8ce00189c239ad95235` |
| `data/models/readme/kimi-k3-1-pro/Inferact--Kimi-K3.1-Pro-DSpark-preview--README.md` | `609f763e9f07db29216ff690fa7b0213dd62d155e45cc06383f3ef8979e36510` |
| `data/models/readme/kimi-k3-1-pro/LithosAI--Kimi-K3.1-Pro-DSpark--README.md` | `e887ce50fbcdf3159c596835d3e39891caebdb6fa9fb50245a3a2ec00cf5491b` |
| `data/models/readme/kimi-k3-1-pro/README.md` | `5daa13793292c65cf198b2f4997c69a21378a1688c40c8b3dbdf48a27dd15085` |
| `data/models/readme/kimi-k3-1-pro/RadixArk--Kimi-K3.1-Dflash2-Preview--README.md` | `49c2501bd42f782222d189dd48d2657aa9700f5af48edd89016aa58effe19750` |
| `data/models/readme/mistral-large-4/README.md` | `498bf4121e75f5582ee276f8ad6c6d96eea78885c878819dd1551c2dd84dc92c` |
| `data/models/readme/mistral-large-4/mistralai--Mistral-Large-4-1T-A52B-NVFP4--README.md` | `25f7c255ebe5f63931061886bdce29d524e0ab505ac13500fd01e2e644c615d8` |
| `data/models/readme/mistral-medium-3-5/README.md` | `6d14ac4dba5a4c8b3d652ea67742ee1b41e424772194b8088cd62603d5032465` |
| `data/models/readme/mistral-medium-3-5/mistralai--Mistral-Medium-3.5-128B-EAGLE--README.md` | `fa49b3f0cabc14b54fb3f18f741ea926ed842f988129bda3c0fe7e01210188a5` |
| `data/models/readme/mistral-medium-3-5/nvidia--Mistral-Medium-3.5-128B-NVFP4--README.md` | `7bbf885d2e4fcb2418a3bcf16af9ac40b2d7ddf20e85a978206bc0c4bafeb764` |
| `data/models/readme/muse-glimmer-30b/README.md` | `2ba646dcbe5b3b97daedc59e64ef19505312fa99b6598cacc0b82d93f4d74163` |
| `data/models/readme/muse-glimmer-30b/meta-models--Muse-Glimmer-30B-assistant--README.md` | `5d574558ca7cdcc9dd9e9283ceacd6f633184528f2805fa53efdb706657b6a84` |
| `data/models/readme/qwen3-8-27b/README.md` | `b8bdd4c23ab87abda560e4061f0fe349aac2b02c5de66e5bca24ecd5a8113875` |
| `data/models/readme/qwen3-8-27b/RadixArk--Qwen3.8-27B-NVFP4--README.md` | `3cfd18e07422e6eff20fcdf8dcdb3c864976dcef0e1e0f2c3f8bf788603203c2` |
| `data/models/readme/qwen3-8-27b/RadixArk--Qwen3.8-27B-NVFP4-BF16-LMHead--README.md` | `10a114243d31db24649ecda5245e30832e6b86e49e939c73725da4a00ee6db9d` |
| `data/models/readme/qwen3-8-flash-next/README.md` | `35ca37ccc366f1ba478dab33841a2c0c18ce53fd62f291ca05341f7728b225b2` |
| `data/models/readme/qwen3-8-flash-next/nvidia--Qwen3.8-Flash-Next-FP4-Local--README.md` | `b0ad2a8a314ca96618e21e40d50c0af6e181e6060f9cdd1996c7074d19284c1a` |

## Écart de copie connu

`data/models/readme/qwen3-8-27b/README.md` est le seul fichier dont les octets
diffèrent de la source. La source au commit `d03c703…` contient 582 fins de
ligne CRLF ; la copie versionnée utilise LF (582 octets de moins). Après
normalisation CRLF→LF, les deux contenus sont identiques. Empreintes :

- source : `57e4bdb258ee1a7d2635c5174ebd4e56abe392505cdb5f8bbb356b0dc4293641` ;
- copie locale : `b8bdd4c23ab87abda560e4061f0fe349aac2b02c5de66e5bca24ecd5a8113875`.

Les 30 autres README sont identiques octet pour octet à la source. Le contenu
de `models.json` embarque la version locale ; aucune valeur de modèle n'est
modifiée par cette normalisation.

## Limites

- Les README sont des copies de provenance : ils ne sont pas réécrits et ne
  constituent pas une source de configuration exécutable.
- Les valeurs `total_b`, `active_b`, `context_tokens` et les revendications de
  performance proviennent du catalogue source ; elles ne sont pas des mesures
  reproduites dans ce dépôt.
- Toute divergence entre `models.json` et les fichiers `readme/**` doit être
  résolue en faveur du commit source indiqué ci-dessus, puis documentée ici.
