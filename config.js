// ============================================================================
// Shifts SRP - PT | Configuration
// ============================================================================
// Pour activer le mode multi-utilisateurs temps réel (Auth + Chat + Fichiers + DB) :
// 1. Créez un projet gratuit sur https://supabase.com
// 2. Exécutez le fichier `supabase-setup.sql` dans SQL Editor de Supabase
// 3. Remplacez SUPABASE_URL et SUPABASE_ANON_KEY ci-dessous par vos clés
//    (Settings -> API dans votre dashboard Supabase)
// Tant que ces valeurs restent vides, l'application fonctionne en Mode Démo local.

window.APP_CONFIG = {
  APP_NAME: "Shifts SRP - PT",
  TEAM_NAME: "ShowroomPrivé · ADR PT",
  TIMEZONE: "Africa/Casablanca",

  // Renseignez vos clés Supabase ici après création du projet :
  SUPABASE_URL: "https://nkaqtgutcmxviwseknmr.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_yipvbxsrQGTfkDoyrJ-uug_GEZb8Xp1",

  // Équipe fixe des 4 agents
  AGENTS: [
    { id: "rabie", name: "Rabie", role: "agent", color: "#046A38", initials: "RA" },
    { id: "badr", name: "Badr", role: "admin", color: "#C8102E", initials: "BA" },
    { id: "mouhssine", name: "Mouhssine", role: "agent", color: "#B8860B", initials: "MO" },
    { id: "abdelmajid", name: "Abdelmajid", role: "agent", color: "#1E56A0", initials: "AB" }
  ],

  // État actuel de la rotation (Vendredi 11/12/2026 -> Vendredi 18/12/2026)
  // Dernier Al Joumoaa effectué : Rabie (11/12/2026) · Dernier départ en pause déjeuner le 11/12/2026 : Badr
  // Prochain Al Joumoaa prévu : Badr (18/12/2026)
  // Ordre de rotation Al Joumoaa : Rabie -> Badr -> Abdelmajid -> Mouhssine -> ...
  JUMUAH_ORDER: ["rabie", "badr", "abdelmajid", "mouhssine"],
  JUMUAH_ANCHOR_FRIDAY: "2026-12-11", // 11/12/2026 : Rabie | 18/12/2026 : Badr
  INITIAL_LAST_FRIDAY_LAST_SLOT: {
    fridayDate: "2026-12-11",
    agentId: "badr"
  },

  // Limite taille fichier dans le chat (en Mo)
  MAX_CHAT_FILE_MB: 20
};
