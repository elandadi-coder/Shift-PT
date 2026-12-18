// ============================================================================
// Shifts SRP - PT | Unified Data Service (Supabase Live + Demo Local Mode)
// ============================================================================

(function () {
  const DEMO_KEY = "srp_pt_demo_store_v1";
  const DEMO_SESSION_KEY = "srp_pt_demo_user_v1";

  let sb = null;
  let currentUser = null; // { id, authUid, name, role, color, initials, email }
  let realtimeChannels = [];

  function isLiveMode() {
    const cfg = window.APP_CONFIG || {};
    return Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase && window.supabase.createClient);
  }

  function initClient() {
    if (isLiveMode() && !sb) {
      sb = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_ANON_KEY);
    }
    return sb;
  }

  function buildDefaultAgents() {
    return (window.APP_CONFIG.AGENTS || []).map(function (a) {
      return Object.assign({}, a, {
        email: a.email || (a.id + "@srp-pt.team"),
        password: a.password || "srp2026",
        active: a.active !== false
      });
    });
  }

  function syncRuntimeAgents(agentsList) {
    if (Array.isArray(agentsList) && agentsList.length > 0) {
      window.APP_CONFIG.AGENTS = agentsList.filter(function (a) { return a.active !== false; });
    }
  }

  function loadDemoStore() {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed.agents || !Array.isArray(parsed.agents) || parsed.agents.length === 0) {
          parsed.agents = buildDefaultAgents();
        }
        parsed.draws = parsed.draws || {};
        parsed.holidays = parsed.holidays || {};
        if (!parsed.draws["2026-12-11"]) {
          parsed.draws["2026-12-11"] = {
            fridayDate: "2026-12-11",
            joumoaaAgent: "rabie",
            avoidedLastSlotAgent: "rabie",
            order: ["rabie", "mouhssine", "abdelmajid", "badr"],
            generatedAt: "2026-12-10T09:00:00.000Z",
            locked: true
          };
        }
        syncRuntimeAgents(parsed.agents);
        return parsed;
      } catch (e) { /* reset below */ }
    }
    const defaultAgents = buildDefaultAgents();
    const seed = {
      agents: defaultAgents,
      absences: {},
      holidays: {},
      draws: {
        "2026-12-11": {
          fridayDate: "2026-12-11",
          joumoaaAgent: "rabie",
          avoidedLastSlotAgent: "rabie",
          order: ["rabie", "mouhssine", "abdelmajid", "badr"],
          generatedAt: "2026-12-10T09:00:00.000Z",
          locked: true
        }
      },
      messages: [
        {
          id: "m-welcome-1",
          sender_id: "badr",
          body: "Bem-vindos ao Shifts SRP - PT! Aqui podemos ver os turnos diários, o sorteio de sexta-feira e o novo desafio de Palavras Cruzadas. 🇵🇹🇲🇦",
          reply_to_id: null,
          reply_preview: null,
          attachments: [],
          reactions: { "👏": ["rabie", "mouhssine"] },
          created_at: new Date(Date.now() - 3600000 * 3).toISOString()
        },
        {
          id: "m-welcome-2",
          sender_id: "rabie",
          body: "Al Joumoaa feito na sexta 11/12! Próxima sexta 18/12 é a vez do Badr no 1º turno.",
          reply_to_id: null,
          reply_preview: null,
          attachments: [],
          reactions: { "👍": ["badr", "abdelmajid"] },
          created_at: new Date(Date.now() - 3600000 * 2).toISOString()
        }
      ],
      progressByAgent: {},
      messagingByAgent: {},
      seenJobIds: []
    };
    localStorage.setItem(DEMO_KEY, JSON.stringify(seed));
    syncRuntimeAgents(defaultAgents);
    return seed;
  }

  function saveDemoStore(store) {
    localStorage.setItem(DEMO_KEY, JSON.stringify(store));
  }

  function getAllAgentsIncludingInactive() {
    if (!isLiveMode()) {
      return loadDemoStore().agents || buildDefaultAgents();
    }
    return window.APP_CONFIG.AGENTS || [];
  }

  function findAgentById(agentId) {
    const list = getAllAgentsIncludingInactive();
    return list.find(function (a) { return a.id === agentId; }) || null;
  }

  // -------------------- AUTHENTICATION --------------------
  async function restoreSession() {
    if (!isLiveMode()) {
      const savedId = localStorage.getItem(DEMO_SESSION_KEY);
      if (savedId) {
        currentUser = findAgentById(savedId);
      }
      return currentUser;
    }

    initClient();
    const res = await sb.auth.getSession();
    const session = res && res.data && res.data.session;
    if (!session || !session.user) return null;
    return await loadLiveProfile(session.user);
  }

  async function loadLiveProfile(authUser) {
    const { data, error } = await sb
      .from("profiles")
      .select("id, agent_id, display_name, role, email")
      .eq("id", authUser.id)
      .single();

    if (error || !data) {
      await sb.auth.signOut();
      if (error) {
        throw new Error("Lecture du profil refusée : " + (error.message || error.code) +
          (error.code ? " [" + error.code + "]" : ""));
      }
      return null;
    }
    const base = findAgentById(data.agent_id) || {
      id: data.agent_id,
      name: data.display_name,
      color: "#046A38",
      initials: (data.display_name || "AG").slice(0, 2).toUpperCase()
    };
    currentUser = {
      id: base.id,
      authUid: authUser.id,
      name: data.display_name || base.name,
      role: data.role || base.role,
      color: base.color,
      initials: base.initials,
      email: data.email || authUser.email
    };
    return currentUser;
  }

  function toAuthEmail(identifier) {
    const clean = String(identifier || "").trim().toLowerCase();
    if (!clean) return "";
    return clean.indexOf("@") !== -1 ? clean : clean + "@agents.com";
  }

  async function signInLive(identifier, password) {
    initClient();
    const authEmail = toAuthEmail(identifier);
    const { data, error } = await sb.auth.signInWithPassword({ email: authEmail, password: password });
    if (error || !data || !data.user) {
      throw new Error((error && error.message) || "Auth error");
    }
    const profile = await loadLiveProfile(data.user);
    if (!profile) {
      throw new Error("Unauthorized account");
    }
    return profile;
  }

  function signInDemo(agentId) {
    const agent = findAgentById(agentId);
    if (!agent || agent.active === false) return null;
    currentUser = Object.assign({}, agent);
    localStorage.setItem(DEMO_SESSION_KEY, agent.id);
    return currentUser;
  }

  function signInLocal(emailOrId, password) {
    const query = String(emailOrId || "").trim().toLowerCase();
    const authEmail = toAuthEmail(query);
    const list = getAllAgentsIncludingInactive();
    const match = list.find(function (a) {
      return (a.email && (a.email.toLowerCase() === query || a.email.toLowerCase() === authEmail)) ||
        a.id.toLowerCase() === query;
    });
    if (!match || match.active === false) {
      throw new Error("Invalid credentials or disabled account");
    }
    if (match.password && match.password !== password) {
      throw new Error("Invalid password");
    }
    currentUser = Object.assign({}, match);
    localStorage.setItem(DEMO_SESSION_KEY, match.id);
    return currentUser;
  }

  async function getAgents(includeInactive) {
    if (!isLiveMode()) {
      const list = loadDemoStore().agents || buildDefaultAgents();
      syncRuntimeAgents(list);
      return includeInactive ? list : list.filter(function (a) { return a.active !== false; });
    }
    const { data, error } = await sb.from("profiles").select("*").order("created_at", { ascending: true });
    if (error) return window.APP_CONFIG.AGENTS || [];
    const mapped = (data || []).map(function (row) {
      const fallback = (window.APP_CONFIG.AGENTS || []).find(function (a) { return a.id === row.agent_id; }) || {};
      return {
        id: row.agent_id,
        authUid: row.id,
        name: row.display_name,
        email: row.email,
        role: row.role,
        color: row.color || fallback.color || "#046A38",
        initials: row.initials || fallback.initials || (row.display_name || "AG").slice(0, 2).toUpperCase(),
        active: row.active !== false
      };
    });
    if (mapped.length > 0) syncRuntimeAgents(mapped);
    return includeInactive ? mapped : mapped.filter(function (a) { return a.active !== false; });
  }

  async function createAgentAccount(payload) {
    const rawPseudo = String(payload.id || payload.name || "").trim();
    const cleanId = rawPseudo.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!cleanId) throw new Error("Pseudo invalide");
    const email = toAuthEmail(cleanId);
    const name = String(payload.name || rawPseudo).trim();
    const displayName = name.charAt(0).toUpperCase() + name.slice(1);
    const password = String(payload.password || "").trim();
    if (password.length < 6) throw new Error("Mot de passe trop court (min. 6 caractères)");

    const newAgent = {
      id: cleanId,
      name: displayName,
      email: email,
      password: password,
      role: payload.role === "admin" ? "admin" : "agent",
      color: payload.color || "#046A38",
      initials: displayName.slice(0, 2).toUpperCase(),
      active: true
    };

    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.agents = store.agents || buildDefaultAgents();
      if (store.agents.some(function (a) { return a.id === cleanId || (a.email && a.email.toLowerCase() === email); })) {
        throw new Error("Un agent avec ce pseudo existe déjà");
      }
      store.agents.push(newAgent);
      saveDemoStore(store);
      syncRuntimeAgents(store.agents);
      return newAgent;
    }

    // Isolated client with persistSession:false so signUp never overwrites/logs out the current admin session
    const signupClient = window.supabase.createClient(
      window.APP_CONFIG.SUPABASE_URL,
      window.APP_CONFIG.SUPABASE_ANON_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
    );

    const { data, error } = await signupClient.auth.signUp({
      email: email,
      password: password,
      options: { data: { agent_id: cleanId, display_name: displayName, role: newAgent.role } }
    });
    if (error) throw error;
    if (data && data.user) {
      const { error: profErr } = await sb.from("profiles").upsert({
        id: data.user.id,
        agent_id: cleanId,
        display_name: displayName,
        role: newAgent.role,
        email: email,
        color: newAgent.color,
        initials: newAgent.initials,
        active: true
      });
      if (profErr) throw profErr;
    }
    await getAgents(true);
    return newAgent;
  }

  async function updateAgentAccount(agentId, updates) {
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.agents = store.agents || buildDefaultAgents();
      const idx = store.agents.findIndex(function (a) { return a.id === agentId; });
      if (idx === -1) throw new Error("Agent introuvable");
      const target = store.agents[idx];
      if (updates.name) target.name = String(updates.name).trim();
      if (updates.email) target.email = String(updates.email).trim().toLowerCase();
      if (updates.role) target.role = updates.role === "admin" ? "admin" : "agent";
      if (updates.color) target.color = updates.color;
      if (updates.initials) target.initials = String(updates.initials).toUpperCase().slice(0, 2);
      if (typeof updates.active === "boolean") target.active = updates.active;
      if (updates.password && String(updates.password).trim().length >= 4) {
        target.password = String(updates.password).trim();
      }
      saveDemoStore(store);
      syncRuntimeAgents(store.agents);
      return target;
    }

    const patch = {};
    if (updates.name) patch.display_name = String(updates.name).trim();
    if (updates.email) patch.email = String(updates.email).trim().toLowerCase();
    if (updates.role) patch.role = updates.role === "admin" ? "admin" : "agent";
    if (updates.color) patch.color = updates.color;
    if (updates.initials) patch.initials = String(updates.initials).toUpperCase().slice(0, 2);
    if (typeof updates.active === "boolean") patch.active = updates.active;
    const { error } = await sb.from("profiles").update(patch).eq("agent_id", agentId);
    if (error) throw error;
    await getAgents(true);
  }

  async function deleteAgentAccount(agentId) {
    if (currentUser && currentUser.id === agentId) {
      throw new Error("Impossible de supprimer votre propre compte connecté");
    }
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.agents = (store.agents || buildDefaultAgents()).filter(function (a) { return a.id !== agentId; });
      saveDemoStore(store);
      syncRuntimeAgents(store.agents);
      return;
    }
    const { error } = await sb.from("profiles").delete().eq("agent_id", agentId);
    if (error) throw error;
    await getAgents(true);
  }

  // Changement de mot de passe par l'agent connecté (vérifie l'ancien, puis met à jour)
  async function changePassword(currentPassword, newPassword) {
    if (!isLiveMode() || !sb) throw new Error("DEMO");
    const u = await sb.auth.getUser();
    const email = u && u.data && u.data.user && u.data.user.email;
    if (!email) throw new Error("GENERIC");
    const check = await sb.auth.signInWithPassword({ email: email, password: currentPassword });
    if (check.error) throw new Error("CURRENT");
    const res = await sb.auth.updateUser({ password: newPassword });
    if (res.error) {
      const msg = String(res.error.message || "").toLowerCase();
      if (msg.indexOf("different") !== -1 || msg.indexOf("same") !== -1) throw new Error("SAME");
      if (msg.indexOf("least") !== -1 || msg.indexOf("weak") !== -1 || msg.indexOf("short") !== -1) throw new Error("SHORT");
      throw new Error("GENERIC");
    }
    return true;
  }

  async function signOut() {
    unsubscribeAll();
    currentUser = null;
    if (isLiveMode() && sb) {
      await sb.auth.signOut();
    } else {
      localStorage.removeItem(DEMO_SESSION_KEY);
    }
  }

  function getCurrentUser() {
    return currentUser;
  }

  // -------------------- ABSENCES & FRIDAY DRAWS --------------------
  async function getAbsencesMap() {
    if (!isLiveMode()) {
      return loadDemoStore().absences || {};
    }
    const { data, error } = await sb.from("absences").select("absence_date, absent_agents");
    if (error) throw error;
    const map = {};
    (data || []).forEach(function (row) {
      if (row.absent_agents && row.absent_agents.length > 0) {
        map[row.absence_date] = row.absent_agents;
      }
    });
    return map;
  }

  async function saveAbsencesForDate(dateStr, agentIds) {
    if (!isLiveMode()) {
      const store = loadDemoStore();
      if (!agentIds || agentIds.length === 0) {
        delete store.absences[dateStr];
      } else {
        store.absences[dateStr] = agentIds.slice();
      }
      saveDemoStore(store);
      return store.absences;
    }

    if (!agentIds || agentIds.length === 0) {
      const { error } = await sb.from("absences").delete().eq("absence_date", dateStr);
      if (error) throw error;
    } else {
      const { error } = await sb.from("absences").upsert({
        absence_date: dateStr,
        absent_agents: agentIds,
        updated_by: currentUser ? currentUser.id : null,
        updated_at: new Date().toISOString()
      }, { onConflict: "absence_date" });
      if (error) throw error;
    }
    return await getAbsencesMap();
  }

  async function getDrawsMap() {
    if (!isLiveMode()) {
      return loadDemoStore().draws || {};
    }
    const { data, error } = await sb.from("friday_draws").select("*");
    if (error) throw error;
    const map = {};
    (data || []).forEach(function (row) {
      map[row.friday_date] = {
        fridayDate: row.friday_date,
        joumoaaAgent: row.joumoaa_agent,
        avoidedLastSlotAgent: row.avoided_last_slot_agent,
        order: row.slot_order,
        generatedAt: row.generated_at,
        locked: row.locked
      };
    });
    return map;
  }

  // -------------------- JOURS FÉRIÉS (corrections manuelles de l'admin) --------------------
  // Les fériés du Portugal sont calculés automatiquement (shifts.js).
  // Ici on stocke seulement les corrections : { "YYYY-MM-DD": { isHoliday: bool, name: "..." } }
  async function loadHolidays() {
    let map = {};
    if (!isLiveMode()) {
      map = loadDemoStore().holidays || {};
    } else {
      const { data, error } = await sb.from("holiday_overrides").select("*");
      if (error) {
        console.warn("holiday_overrides indisponible (exécuter supabase-holidays.sql):", error.message);
      } else {
        (data || []).forEach(function (row) {
          map[row.holiday_date] = { isHoliday: row.is_holiday, name: row.name || "" };
        });
      }
    }
    window.ShiftEngine.setHolidayOverrides(map);
    return map;
  }

  async function saveHolidayOverride(dateStr, isHoliday, name) {
    const entry = { isHoliday: Boolean(isHoliday), name: name || "" };
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.holidays = store.holidays || {};
      store.holidays[dateStr] = entry;
      saveDemoStore(store);
    } else {
      const { error } = await sb.from("holiday_overrides").upsert({
        holiday_date: dateStr,
        is_holiday: entry.isHoliday,
        name: entry.name,
        updated_by: currentUser ? currentUser.id : null,
        updated_at: new Date().toISOString()
      }, { onConflict: "holiday_date" });
      if (error) throw error;
    }
    return await loadHolidays();
  }

  // Supprime la correction : la date revient à son état automatique (férié auto, ou jour normal)
  async function removeHolidayOverride(dateStr) {
    if (!isLiveMode()) {
      const store = loadDemoStore();
      if (store.holidays) delete store.holidays[dateStr];
      saveDemoStore(store);
    } else {
      const { error } = await sb.from("holiday_overrides").delete().eq("holiday_date", dateStr);
      if (error) throw error;
    }
    return await loadHolidays();
  }

  async function ensureFridayDraw(fridayStr, absencesMap, drawsMap) {
    // Vendredi férié : aucun tirage, Al Joumoaa reporté au vendredi suivant
    if (window.ShiftEngine.isHoliday(fridayStr)) return null;
    if (drawsMap[fridayStr]) return drawsMap[fridayStr];
    if (!window.ShiftEngine.isThursday09PassedForFriday(fridayStr)) return null;

    const draw = window.ShiftEngine.buildFridayDraw(fridayStr, drawsMap, absencesMap, null);
    if (!draw) return null;

    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.draws[fridayStr] = draw;
      saveDemoStore(store);
      drawsMap[fridayStr] = draw;
      return draw;
    }

    // Le tirage est calculé par le moteur (équilibré + fériés), puis enregistré de façon atomique :
    // si un autre agent l'a déjà enregistré, le sien est conservé (on ne l'écrase jamais).
    const res = await sb.rpc("save_friday_draw_if_absent", {
      p_friday_date: fridayStr,
      p_joumoaa: draw.joumoaaAgent,
      p_avoided: draw.avoidedLastSlotAgent,
      p_order: draw.order
    });
    if (res.error) {
      console.warn("save_friday_draw_if_absent indisponible (exécuter supabase-holidays.sql):", res.error.message);
      return null;
    }
    const fresh = await getDrawsMap();
    Object.assign(drawsMap, fresh);
    return drawsMap[fridayStr] || null;
  }

  async function adminSaveFridayDraw(fridayStr, overrideJoumoaaId, absencesMap, drawsMap) {
    const draw = window.ShiftEngine.buildFridayDraw(fridayStr, drawsMap, absencesMap, overrideJoumoaaId);
    if (!draw) return null; // vendredi férié
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.draws[fridayStr] = draw;
      saveDemoStore(store);
      return draw;
    }

    const { error } = await sb.from("friday_draws").upsert({
      friday_date: fridayStr,
      joumoaa_agent: draw.joumoaaAgent,
      avoided_last_slot_agent: draw.avoidedLastSlotAgent,
      slot_order: draw.order,
      generated_at: draw.generatedAt,
      locked: true
    }, { onConflict: "friday_date" });
    if (error) throw error;
    return draw;
  }

  // -------------------- PRIVATE CHAT & FILE SHARING --------------------
  async function resolveLiveAttachmentUrls(attachments) {
    if (!attachments || attachments.length === 0) return [];
    const out = [];
    for (let i = 0; i < attachments.length; i++) {
      const att = attachments[i];
      if (att.path && sb) {
        const { data } = await sb.storage.from("team-chat-files").createSignedUrl(att.path, 86400);
        out.push(Object.assign({}, att, { url: (data && data.signedUrl) || att.url || "" }));
      } else {
        out.push(att);
      }
    }
    return out;
  }

  async function getMessages() {
    if (!isLiveMode()) {
      return loadDemoStore().messages || [];
    }
    const { data, error } = await sb
      .from("chat_messages")
      .select("*")
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) throw error;

    const msgs = data || [];
    for (let i = 0; i < msgs.length; i++) {
      msgs[i].attachments = await resolveLiveAttachmentUrls(msgs[i].attachments || []);
    }
    return msgs;
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error("File read error")); };
      reader.readAsDataURL(file);
    });
  }

  async function sendMessage(text, files, replyObj) {
    const senderId = currentUser.id;
    const uploadedAttachments = [];

    for (let i = 0; i < (files || []).length; i++) {
      const file = files[i];
      if (!isLiveMode()) {
        // Demo mode: store DataURL if <= 2MB, else Blob URL for current session
        let url;
        if (file.size <= 2 * 1024 * 1024) {
          url = await readFileAsDataUrl(file);
        } else {
          url = URL.createObjectURL(file);
        }
        uploadedAttachments.push({
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          url: url
        });
      } else {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = senderId + "/" + Date.now() + "_" + safeName;
        const { error: upErr } = await sb.storage
          .from("team-chat-files")
          .upload(path, file, { upsert: false, contentType: file.type || "application/octet-stream" });
        if (upErr) throw upErr;

        const { data: signed } = await sb.storage.from("team-chat-files").createSignedUrl(path, 86400);
        uploadedAttachments.push({
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          path: path,
          url: (signed && signed.signedUrl) || ""
        });
      }
    }

    const msgPayload = {
      sender_id: senderId,
      body: text || "",
      reply_to_id: replyObj ? replyObj.id : null,
      reply_preview: replyObj ? replyObj.preview : null,
      attachments: uploadedAttachments,
      reactions: {},
      created_at: new Date().toISOString()
    };

    if (!isLiveMode()) {
      const store = loadDemoStore();
      msgPayload.id = "m-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
      store.messages.push(msgPayload);
      saveDemoStore(store);
      return msgPayload;
    }

    const { data, error } = await sb.from("chat_messages").insert(msgPayload).select().single();
    if (error) throw error;
    data.attachments = await resolveLiveAttachmentUrls(data.attachments || []);
    return data;
  }

  async function toggleReaction(msgId, emoji) {
    const agentId = currentUser.id;
    if (!isLiveMode()) {
      const store = loadDemoStore();
      const msg = store.messages.find(function (m) { return m.id === msgId; });
      if (!msg) return;
      msg.reactions = msg.reactions || {};
      const list = msg.reactions[emoji] || [];
      const idx = list.indexOf(agentId);
      if (idx === -1) list.push(agentId); else list.splice(idx, 1);
      if (list.length === 0) delete msg.reactions[emoji]; else msg.reactions[emoji] = list;
      saveDemoStore(store);
      return msg;
    }

    const { data: existing, error: fetchErr } = await sb
      .from("chat_messages")
      .select("reactions")
      .eq("id", msgId)
      .single();
    if (fetchErr || !existing) return null;

    const reactions = existing.reactions || {};
    const arr = reactions[emoji] || [];
    const pos = arr.indexOf(agentId);
    if (pos === -1) arr.push(agentId); else arr.splice(pos, 1);
    if (arr.length === 0) delete reactions[emoji]; else reactions[emoji] = arr;

    const { data, error } = await sb
      .from("chat_messages")
      .update({ reactions: reactions })
      .eq("id", msgId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  // -------------------- CROSSWORD PROGRESS & RANKING --------------------
  function emptyProgress(agentId) {
    return {
      agent_id: agentId,
      solved_puzzles: [],
      puzzle_states: {},
      words_solved: 0,
      score: 0,
      highest_level: 1,
      updated_at: new Date().toISOString()
    };
  }

  async function getAllProgress() {
    const agents = window.APP_CONFIG.AGENTS || [];
    if (!isLiveMode()) {
      const store = loadDemoStore();
      const out = {};
      agents.forEach(function (a) {
        out[a.id] = (store.progressByAgent && store.progressByAgent[a.id]) || emptyProgress(a.id);
      });
      return out;
    }

    const { data, error } = await sb.from("crossword_progress").select("*");
    if (error) throw error;
    const out = {};
    agents.forEach(function (a) { out[a.id] = emptyProgress(a.id); });
    (data || []).forEach(function (row) {
      out[row.agent_id] = row;
    });
    return out;
  }

  async function saveMyProgress(progressObj) {
    const agentId = currentUser.id;
    const record = {
      agent_id: agentId,
      solved_puzzles: progressObj.solved_puzzles || [],
      puzzle_states: progressObj.puzzle_states || {},
      words_solved: progressObj.words_solved || 0,
      score: progressObj.score || 0,
      highest_level: progressObj.highest_level || 1,
      updated_at: new Date().toISOString()
    };

    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.progressByAgent = store.progressByAgent || {};
      store.progressByAgent[agentId] = record;
      saveDemoStore(store);
      return record;
    }

    const { error } = await sb
      .from("crossword_progress")
      .upsert(record, { onConflict: "agent_id" });
    if (error) throw error;
    return record;
  }

  // -------------------- REALTIME SUBSCRIPTIONS --------------------
  function subscribeRealtime(handlers) {
    unsubscribeAll();
    if (!isLiveMode() || !sb) return;

    const ch = sb.channel("srp-pt-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages" }, function () {
        if (handlers.onChatChange) handlers.onChatChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "absences" }, function () {
        if (handlers.onScheduleChange) handlers.onScheduleChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "friday_draws" }, function () {
        if (handlers.onScheduleChange) handlers.onScheduleChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "holiday_overrides" }, function () {
        if (handlers.onScheduleChange) handlers.onScheduleChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "jokes" }, function () {
        if (handlers.onJokesChange) handlers.onJokesChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "joke_ratings" }, function () {
        if (handlers.onJokesChange) handlers.onJokesChange();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "crossword_progress" }, function () {
        if (handlers.onProgressChange) handlers.onProgressChange();
      })
      .subscribe();

    realtimeChannels.push(ch);
  }

  function unsubscribeAll() {
    if (sb && realtimeChannels.length > 0) {
      realtimeChannels.forEach(function (c) { sb.removeChannel(c); });
    }
    realtimeChannels = [];
  }

  // -------------------- PRIVATE PER-AGENT MESSAGING (WhatsApp & Messenger) --------------------
  function getPrivateMessagingState() {
    if (!currentUser) return { whatsapp: {}, messenger: {}, inbox: [] };
    const key = "srp_pt_private_msg_" + currentUser.id;
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    return {
      whatsapp: { connected: false, phone: "", displayName: "", webhookUrl: "", token: "", connectedAt: null },
      messenger: { connected: false, accountName: "", pageId: "", webhookUrl: "", token: "", connectedAt: null },
      inbox: []
    };
  }

  function savePrivateMessagingState(nextState) {
    if (!currentUser) return nextState;
    const key = "srp_pt_private_msg_" + currentUser.id;
    localStorage.setItem(key, JSON.stringify(nextState));
    return nextState;
  }

  // -------------------- LUSOPHONE JOB OFFERS STATE --------------------
  function getSeenJobIds() {
    if (!isLiveMode()) {
      return loadDemoStore().seenJobIds || [];
    }
    try {
      return JSON.parse(localStorage.getItem("srp_pt_seen_jobs") || "[]");
    } catch (e) { return []; }
  }

  function markJobsSeen(ids) {
    const merged = Array.from(new Set((getSeenJobIds() || []).concat(ids || [])));
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.seenJobIds = merged;
      saveDemoStore(store);
    } else {
      localStorage.setItem("srp_pt_seen_jobs", JSON.stringify(merged));
    }
    return merged;
  }


  // -------------------- JOKES (Loisirs) --------------------
  function moroccoToday() {
    return window.ShiftEngine.getMoroccoNowParts().dateStr;
  }

  async function getJokesData() {
    const since = window.ShiftEngine.addDays(moroccoToday(), -30);
    if (!isLiveMode()) {
      const store = loadDemoStore();
      const jokes = (store.jokes || []).filter(function (j) { return j.joke_date >= since; });
      return { jokes: jokes, ratings: store.jokeRatings || [] };
    }
    const jr = await sb.from("jokes").select("*").gte("joke_date", since).order("created_at", { ascending: true });
    if (jr.error) throw jr.error;
    const jokes = jr.data || [];
    let ratings = [];
    if (jokes.length > 0) {
      const rr = await sb.from("joke_ratings").select("*").in("joke_id", jokes.map(function (j) { return j.id; }));
      if (rr.error) throw rr.error;
      ratings = rr.data || [];
    }
    return { jokes: jokes, ratings: ratings };
  }

  async function addJoke(text) {
    const body = String(text || "").trim();
    const today = moroccoToday();
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.jokes = store.jokes || [];
      if (store.jokes.some(function (j) { return j.author_id === currentUser.id && j.joke_date === today; })) {
        throw new Error("ALREADY_POSTED");
      }
      const joke = {
        id: "j_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        author_id: currentUser.id, body: body, joke_date: today, created_at: new Date().toISOString()
      };
      store.jokes.push(joke);
      saveDemoStore(store);
      return joke;
    }
    const res = await sb.from("jokes").insert({ author_id: currentUser.id, body: body, joke_date: today }).select().single();
    if (res.error) {
      if (res.error.code === "23505") throw new Error("ALREADY_POSTED");
      throw res.error;
    }
    return res.data;
  }

  async function rateJoke(jokeId, score) {
    const value = Math.max(1, Math.min(10, Math.round(Number(score))));
    if (!isLiveMode()) {
      const store = loadDemoStore();
      store.jokeRatings = store.jokeRatings || [];
      if (store.jokeRatings.some(function (r) { return r.joke_id === jokeId && r.rater_id === currentUser.id; })) {
        throw new Error("ALREADY_RATED");
      }
      store.jokeRatings.push({ joke_id: jokeId, rater_id: currentUser.id, score: value, created_at: new Date().toISOString() });
      saveDemoStore(store);
      return true;
    }
    const res = await sb.from("joke_ratings").insert({ joke_id: jokeId, rater_id: currentUser.id, score: value });
    if (res.error) {
      if (res.error.code === "23505") throw new Error("ALREADY_RATED");
      throw res.error;
    }
    return true;
  }

  window.DataService = {
    isLiveMode: isLiveMode,
    restoreSession: restoreSession,
    signInLive: signInLive,
    signInLocal: signInLocal,
    signInDemo: signInDemo,
    signOut: signOut,
    changePassword: changePassword,
    getCurrentUser: getCurrentUser,
    getAgents: getAgents,
    createAgentAccount: createAgentAccount,
    updateAgentAccount: updateAgentAccount,
    deleteAgentAccount: deleteAgentAccount,
    getAbsencesMap: getAbsencesMap,
    saveAbsencesForDate: saveAbsencesForDate,
    getDrawsMap: getDrawsMap,
    loadHolidays: loadHolidays,
    saveHolidayOverride: saveHolidayOverride,
    removeHolidayOverride: removeHolidayOverride,
    ensureFridayDraw: ensureFridayDraw,
    adminSaveFridayDraw: adminSaveFridayDraw,
    getMessages: getMessages,
    sendMessage: sendMessage,
    toggleReaction: toggleReaction,
    getAllProgress: getAllProgress,
    saveMyProgress: saveMyProgress,
    getPrivateMessagingState: getPrivateMessagingState,
    savePrivateMessagingState: savePrivateMessagingState,
    getSeenJobIds: getSeenJobIds,
    markJobsSeen: markJobsSeen,
    subscribeRealtime: subscribeRealtime,
    getJokesData: getJokesData,
    addJoke: addJoke,
    rateJoke: rateJoke,
    unsubscribeAll: unsubscribeAll
  };
})();
