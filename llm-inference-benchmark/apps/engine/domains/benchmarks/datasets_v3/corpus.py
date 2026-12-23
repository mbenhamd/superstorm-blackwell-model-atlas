"""Corpus déterministe de jetons cl100k pour les datasets synthétiques."""

import random

from apps.engine.constants import WORKLOAD_SEED_DEFAULT
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import load_cl100k_tokenizer

CORPUS_TOKEN_COUNT = 4096
_VOCAB_SIZE = 100256


def build_corpus_token_ids(random_seed: int) -> list[int]:
    """Construit un flux de jetons reproductible : même graine, même corpus."""
    rng = random.Random(random_seed)
    return [rng.randrange(_VOCAB_SIZE) for _ in range(CORPUS_TOKEN_COUNT)]


def _repeated_corpus_ids(token_count: int, random_seed: int) -> list[int]:
    """Étend le corpus de base par répétition déterministe jusqu'à ``token_count``."""
    ids = build_corpus_token_ids(random_seed)
    if token_count <= len(ids):
        return ids[:token_count]
    repeats = (token_count + len(ids) - 1) // len(ids)
    return (ids * repeats)[:token_count]


def wrapped_corpus_slice(
    token_count: int,
    offset: int = 0,
    random_seed: int = WORKLOAD_SEED_DEFAULT,
) -> str:
    """Découpe circulaire du corpus, utile pour les préfixes partagés.

    Le décodage peut décaler légèrement le nombre de jetons restitués ; utiliser
    :func:`text_with_exact_token_count` lorsqu'un compte exact est requis.
    """
    if token_count < 0:
        raise ValueError("token_count doit être positif ou nul")
    if token_count == 0:
        return ""
    tokenizer = load_cl100k_tokenizer()
    ids = build_corpus_token_ids(random_seed)
    selected = [ids[(offset + index) % len(ids)] for index in range(token_count)]
    return tokenizer.decode(selected)


def text_with_exact_token_count(
    token_count: int,
    random_seed: int = WORKLOAD_SEED_DEFAULT,
) -> str:
    """Produit un texte dont l'encodage cl100k compte exactement ``token_count`` jetons."""
    if token_count < 0:
        raise ValueError("token_count doit être positif ou nul")
    if token_count == 0:
        return ""
    tokenizer = load_cl100k_tokenizer()
    if token_count <= 256:
        # Le décodage peut fusionner des jetons voisins : essayer plusieurs
        # décalages déterministes évite l'oscillation d'une largeur unique.
        base_ids = build_corpus_token_ids(random_seed)
        for offset in range(min(64, len(base_ids))):
            selected = [base_ids[(offset + index) % len(base_ids)] for index in range(token_count)]
            text = tokenizer.decode(selected)
            if len(tokenizer.encode(text)) == token_count:
                return text
    source_ids = _repeated_corpus_ids(token_count + 256, random_seed)
    width = token_count
    for _ in range(4 * token_count + 64):
        text = tokenizer.decode(source_ids[:width])
        actual = len(tokenizer.encode(text))
        if actual == token_count:
            return text
        width += 1 if actual < token_count else -1
        if width <= 0 or width > len(source_ids):
            break
    # Dernier recours déterministe : un jeton « the » par jeton demandé.
    filler = " the" * token_count
    if len(tokenizer.encode(filler)) == token_count:
        return filler
    raise ValueError(f"impossible d'atteindre exactement {token_count} jetons")
