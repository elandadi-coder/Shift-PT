// ============================================================================
// Shifts SRP - PT | Lusophone / Portuguese Job Offers & Strict Filter Engine
// ============================================================================

(function () {
  // Strict positive patterns: must explicitly require Portuguese language
  const STRICT_PT_PATTERNS = [
    /\bportugais\b/i,
    /\bportugu[eê]s(a)?\b/i,
    /\bportuguese\b/i,
    /\blusophone(s)?\b/i,
    /\blus[oó]fono(s|a|as)?\b/i,
    /\bpt[\s\-\/]?pt\b/i,
    /\bpt[\s\-\/]?br\b/i,
    /\blangue\s+portugaise\b/i,
    /\bfluente\s+em\s+portugu[eê]s\b/i
  ];

  // False-positive guard: if "portugal" appears ONLY as a location/client without any language keyword
  const FALSE_POSITIVE_ONLY_PATTERNS = [
    /\b(espagnol|spanish|italien|italian|allemand|german|n[eé]erlandais|dutch)\s+(natif|bilingue|courant|c1|c2|exig[eé]|requerido)\b/i
  ];

  function isStrictPortugueseOffer(offer) {
    if (!offer) return false;
    const text = [
      offer.title || "",
      offer.description || "",
      (offer.languages || []).join(" "),
      (offer.tags || []).join(" ")
    ].join(" ");

    const hasPtLanguage = STRICT_PT_PATTERNS.some(function (rx) { return rx.test(text); });
    if (!hasPtLanguage) return false;

    // Extra guard: if title explicitly targets another language and Portuguese is not in title/languages
    const titleHasOtherLang = FALSE_POSITIVE_ONLY_PATTERNS.some(function (rx) { return rx.test(offer.title || ""); });
    const titleOrLangHasPt = STRICT_PT_PATTERNS.some(function (rx) {
      return rx.test((offer.title || "") + " " + (offer.languages || []).join(" "));
    });
    if (titleHasOtherLang && !titleOrLangHasPt) return false;

    return true;
  }

  // Base feed (includes intentional non-Portuguese / false-positive items to prove strict filtering)
  const BASE_OFFERS = [
    {
      id: "job-lus-001",
      title: "Conseiller Clientèle Lusophone (Portugais C1/C2) — H/F",
      company: "Majorel Maroc",
      location: "Casablanca (Nearshore)",
      sector: "call_center",
      contract: "CDI · Temps plein",
      salary: "7 500 – 9 000 MAD + Primes",
      languages: ["Portugais C1/C2", "Français"],
      description: "Gestion des demandes clients (appels & back-office) pour un grand compte e-commerce au Portugal. Maîtrise parfaite du portugais exigée.",
      publishedAt: "2026-12-14",
      url: "https://www.rekrute.com"
    },
    {
      id: "job-lus-002",
      title: "Chargé(e) d'Assistance Technique Bilingue Portugais",
      company: "Concentrix",
      location: "Rabat (Technopolis)",
      sector: "call_center",
      contract: "CDI",
      salary: "8 000 MAD net + Transport",
      languages: ["Portugais courant", "Anglais B1"],
      description: "Support technique niveau 1 pour utilisateurs lusophones. Profil bilingue portugais indispensable.",
      publishedAt: "2026-12-14",
      url: "https://www.emploi.ma"
    },
    {
      id: "job-lus-003",
      title: "Comptable Fournisseurs — Marché Lusophone (Portugais exigé)",
      company: "Alten Delivery Center",
      location: "Rabat / Hybride",
      sector: "finance",
      contract: "CDI",
      salary: "11 000 – 13 500 MAD",
      languages: ["Portugais B2/C1", "Français"],
      description: "Traitement des factures et relances fournisseurs pour nos filiales au Portugal et au Brésil. Langue portugaise obligatoire.",
      publishedAt: "2026-12-13",
      url: "https://www.linkedin.com/jobs"
    },
    {
      id: "job-lus-004",
      title: "Business Developer Lusófono (Export & B2B)",
      company: "Atlas Trade Partners",
      location: "Tanger",
      sector: "commerce",
      contract: "CDI",
      salary: "10 000 MAD + Commissions",
      languages: ["Português nativo/fluente", "Français"],
      description: "Prospection et suivi des partenaires commerciaux entre le Maroc et le Portugal. Maîtrise du portugais à l'oral et à l'écrit.",
      publishedAt: "2026-12-13",
      url: "https://www.linkedin.com/jobs"
    },
    {
      id: "job-lus-005",
      title: "Modérateur de Contenu & Trust/Safety (Portugais PT/BR)",
      company: "Teleperformance",
      location: "Casablanca",
      sector: "tech",
      contract: "CDI · Shifts rotatifs",
      salary: "7 800 MAD + Bonus",
      languages: ["Portugais (PT ou BR)"],
      description: "Analyse et modération de contenus numériques pour le marché lusophone. Excellente compréhension culturelle et linguistique du portugais.",
      publishedAt: "2026-12-12",
      url: "https://www.rekrute.com"
    },
    {
      id: "job-lus-006",
      title: "Concierge Voyage & Réservations — Langue Portugaise",
      company: "VisitMaroc Luxury",
      location: "Marrakech",
      sector: "tourism",
      contract: "CDI",
      salary: "8 500 MAD",
      languages: ["Portugais courant", "Anglais"],
      description: "Accueil et organisation de séjours sur mesure pour une clientèle venue du Portugal et du Brésil.",
      publishedAt: "2026-12-12",
      url: "https://www.emploi.ma"
    },
    // Intentional false positives to demonstrate strict filtering:
    {
      id: "job-fp-001",
      title: "Conseiller Clientèle Hispanophone (Espagnol Natif)",
      company: "CallCenter Pro",
      location: "Tanger",
      sector: "call_center",
      contract: "CDI",
      salary: "7 000 MAD",
      languages: ["Espagnol C2"],
      description: "Projet touristique couvrant la péninsule ibérique (Espagne et Portugal) uniquement en langue espagnole.",
      publishedAt: "2026-12-14",
      url: "#"
    },
    {
      id: "job-fp-002",
      title: "Développeur Full-Stack React / Node.js",
      company: "TechNearshore",
      location: "Casablanca",
      sector: "tech",
      contract: "CDI",
      salary: "16 000 MAD",
      languages: ["Français", "Anglais"],
      description: "Équipe travaillant avec des clients au Portugal et en France. Langues de travail : français et anglais uniquement.",
      publishedAt: "2026-12-14",
      url: "#"
    }
  ];

  // Additional offers discovered on refresh
  const DISCOVERY_POOL = [
    {
      id: "job-lus-101",
      title: "Téléconseiller Back-Office E-commerce Portugais (Télétravail)",
      company: "Webhelp / Concentrix",
      location: "Télétravail (Maroc)",
      sector: "call_center",
      contract: "CDI",
      salary: "8 200 MAD",
      languages: ["Portugais C1", "Français"],
      description: "Traitement des tickets SAV et réclamations en portugais pour une enseigne de mode européenne.",
      publishedAt: "2026-12-14",
      url: "https://www.rekrute.com"
    },
    {
      id: "job-lus-102",
      title: "Analyste Service Desk IT — Portugais Obligatoire",
      company: "Capgemini Engineering",
      location: "Casablanca",
      sector: "tech",
      contract: "CDI",
      salary: "12 000 MAD",
      languages: ["Portugais B2+", "Anglais"],
      description: "Support IT N1/N2 pour les collaborateurs basés à Lisbonne et Porto. Maîtrise du portugais exigée.",
      publishedAt: "2026-12-14",
      url: "https://www.linkedin.com/jobs"
    },
    {
      id: "job-lus-103",
      title: "Spécialiste Recouvrement B2B (Portugais & Français)",
      company: "Foundever",
      location: "Rabat",
      sector: "finance",
      contract: "CDI",
      salary: "9 000 MAD + Primes",
      languages: ["Portugais courant", "Français"],
      description: "Gestion amiable des créances pour portefeuille lusophone.",
      publishedAt: "2026-12-14",
      url: "https://www.emploi.ma"
    }
  ];

  let refreshStep = 0;

  function fetchFilteredOffers(includeNextDiscovery) {
    const rawPool = BASE_OFFERS.slice();
    if (includeNextDiscovery) {
      refreshStep = Math.min(DISCOVERY_POOL.length, refreshStep + 1);
    }
    for (let i = 0; i < refreshStep; i++) {
      rawPool.unshift(DISCOVERY_POOL[i]);
    }

    const matching = rawPool.filter(isStrictPortugueseOffer);
    const rejectedCount = rawPool.length - matching.length;
    const seenIds = new Set(window.DataService ? window.DataService.getSeenJobIds() : []);
    const newOffers = matching.filter(function (o) { return !seenIds.has(o.id); });

    return {
      offers: matching,
      rejectedCount: rejectedCount,
      newOffers: newOffers
    };
  }

  window.JobsService = {
    isStrictPortugueseOffer: isStrictPortugueseOffer,
    fetchFilteredOffers: fetchFilteredOffers
  };
})();
