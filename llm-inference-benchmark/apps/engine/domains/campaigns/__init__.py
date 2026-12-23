"""Profils de campagne MI355X et fixtures locales.

Le CSV de campagne reste la source de vérité des recettes AMD. Ce paquet le
lit sans le modifier, distingue les profils prêts des profils en attente et
applique une recette à un manifeste déjà démarré pour les recettes simulées.
"""

from apps.engine.domains.campaigns.profiles import (
    CampaignProfile,
    CampaignProfileError,
    apply_campaign_profile,
    load_campaign_profile,
    load_campaign_profiles,
)

__all__ = [
    "CampaignProfile",
    "CampaignProfileError",
    "apply_campaign_profile",
    "load_campaign_profile",
    "load_campaign_profiles",
]
