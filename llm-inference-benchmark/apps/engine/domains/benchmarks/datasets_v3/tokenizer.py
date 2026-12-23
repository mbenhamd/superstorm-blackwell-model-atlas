"""Tokeniseur cl100k_base hors ligne, vendu avec le dépôt."""

import hashlib
from functools import lru_cache

import tiktoken
from tiktoken.load import load_tiktoken_bpe

from apps.engine.constants import PROJECT_ROOT

CL100K_BASE_PATH = (
    PROJECT_ROOT
    / "apps"
    / "engine"
    / "domains"
    / "benchmarks"
    / "datasets_v3"
    / "assets"
    / "cl100k_base.tiktoken"
)
CL100K_BASE_SHA256 = "223921b76ee99bde995b7ff738513eef100fb51d18c93597a113bcffe865b2a7"
CL100K_BASE_PATTERN = (
    r"""'(?i:[sdmt]|ll|ve|re)|[^\r\n\p{L}\p{N}]?+\p{L}++|\p{N}{1,3}+|"""
    r""" ?[^\s\p{L}\p{N}]++[\r\n]*+|\s++$|\s*[\r\n]|\s+(?!\S)|\s"""
)
CL100K_BASE_SPECIAL_TOKENS = {
    "<|endoftext|>": 100257,
    "<|fim_prefix|>": 100258,
    "<|fim_middle|>": 100259,
    "<|fim_suffix|>": 100260,
    "<|endofprompt|>": 100276,
}


@lru_cache(maxsize=1)
def load_cl100k_tokenizer() -> tiktoken.Encoding:
    """Charge le BPE vendu, après vérification de son empreinte SHA-256."""
    data = CL100K_BASE_PATH.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != CL100K_BASE_SHA256:
        raise ValueError(f"empreinte cl100k_base inattendue: {digest} != {CL100K_BASE_SHA256}")
    ranks = load_tiktoken_bpe(str(CL100K_BASE_PATH), expected_hash=CL100K_BASE_SHA256)
    return tiktoken.Encoding(
        name="cl100k_base",
        pat_str=CL100K_BASE_PATTERN,
        mergeable_ranks=ranks,
        special_tokens=CL100K_BASE_SPECIAL_TOKENS,
    )


def count_tokens(text: str) -> int:
    """Compte les jetons cl100k d'un texte.

    Les marqueurs de jetons spéciaux (``<|endoftext|>``) sont comptés comme
    du texte ordinaire : le corpus synthétique peut en contenir et une
    mesure ne doit jamais échouer sur un contenu utilisateur. Le comptage
    doit donc désactiver explicitement le refus par défaut de tiktoken.
    """
    return len(load_cl100k_tokenizer().encode(text, disallowed_special=()))
