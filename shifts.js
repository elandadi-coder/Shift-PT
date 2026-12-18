// ============================================================================
// Shifts SRP - PT | Shift Engine, Absence Shifting & Friday Al Joumoaa Draw
// ============================================================================

(function () {
  const SLOTS = [
    { slot: 1, lunch: "12:00 – 13:00", morning: "09:00 – 12:00", afternoon: "13:00 – 19:00" },
    { slot: 2, lunch: "13:00 – 14:00", morning: "09:00 – 13:00", afternoon: "14:00 – 19:00" },
    { slot: 3, lunch: "14:00 – 15:00", morning: "09:00 – 14:00", afternoon: "15:00 – 19:00" },
    { slot: 4, lunch: "15:00 – 16:00", morning: "09:00 – 15:00", afternoon: "16:00 – 19:00" }
  ];

  // Rotation Mon–Thu (1=Mon, 2=Tue, 3=Wed, 4=Thu)
  // Ordre des pauses (1er -> 4e créneau), d'après le planning Matin / Après-midi :
  // Lundi: Rabie, Badr, Mouhssine, Abdelmajid
  // Chaque jour suivant, chaque agent avance d'un créneau (le 4e repasse 1er).
  const MON_THU_ORDER = {
    1: ["rabie", "badr", "mouhssine", "abdelmajid"],
    2: ["abdelmajid", "rabie", "badr", "mouhssine"],
    3: ["mouhssine", "abdelmajid", "rabie", "badr"],
    4: ["badr", "mouhssine", "abdelmajid", "rabie"]
  };

  function getAgentMap() {
    const map = {};
    (window.APP_CONFIG.AGENTS || []).forEach(function (a) {
      map[a.id] = a;
    });
    return map;
  }

  function parseDateUTC(dateStr) {
    const parts = dateStr.split("-").map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  }

  function formatDateUTC(dateObj) {
    const y = dateObj.getUTCFullYear();
    const m = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getUTCDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function addDays(dateStr, days) {
    const d = parseDateUTC(dateStr);
    d.setUTCDate(d.getUTCDate() + days);
    return formatDateUTC(d);
  }

  function getDayOfWeek(dateStr) {
    return parseDateUTC(dateStr).getUTCDay(); // 0=Sun..6=Sat
  }

  function getMoroccoNowParts() {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: window.APP_CONFIG.TIMEZONE || "Africa/Casablanca",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
    const parts = {};
    fmt.formatToParts(now).forEach(function (p) {
      parts[p.type] = p.value;
    });
    const hour = parts.hour === "24" ? "00" : parts.hour;
    return {
      dateStr: parts.year + "-" + parts.month + "-" + parts.day,
      timeStr: hour + ":" + parts.minute + ":" + parts.second,
      hhmm: hour + ":" + parts.minute
    };
  }

  function getMondayOfWeek(dateStr) {
    const dow = getDayOfWeek(dateStr);
    const diff = dow === 0 ? -6 : 1 - dow;
    return addDays(dateStr, diff);
  }

  function getFridayOfWeek(dateStr) {
    return addDays(getMondayOfWeek(dateStr), 4);
  }

  function getUpcomingFriday(fromDateStr) {
    const dow = getDayOfWeek(fromDateStr);
    if (dow === 5) return fromDateStr;
    if (dow === 6) return addDays(fromDateStr, 6);
    if (dow === 0) return addDays(fromDateStr, 5);
    return addDays(fromDateStr, 5 - dow);
  }

  // ==========================================================================
  // JOURS FÉRIÉS (Portugal) : calcul automatique + corrections manuelles de l'admin
  // ==========================================================================
  // holidayOverrides = { "YYYY-MM-DD": { isHoliday: true|false, name: "..." } }
  //  - isHoliday:true  -> jour férié ajouté (ou renommé) manuellement
  //  - isHoliday:false -> jour férié automatique désactivé manuellement
  let holidayOverrides = {};
  const autoHolidayCache = {};

  function easterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return formatDateUTC(new Date(Date.UTC(year, month - 1, day)));
  }

  function getAutoHolidays(year) {
    if (autoHolidayCache[year]) return autoHolidayCache[year];
    const map = {};
    [
      ["01-01", "Ano Novo"],
      ["04-25", "Dia da Liberdade"],
      ["05-01", "Dia do Trabalhador"],
      ["06-10", "Dia de Portugal"],
      ["08-15", "Assunção de Nossa Senhora"],
      ["10-05", "Implantação da República"],
      ["11-01", "Dia de Todos os Santos"],
      ["12-01", "Restauração da Independência"],
      ["12-08", "Imaculada Conceição"],
      ["12-25", "Natal"]
    ].forEach(function (h) { map[year + "-" + h[0]] = h[1]; });
    const easter = easterSunday(year);
    map[addDays(easter, -2)] = "Sexta-feira Santa";
    map[easter] = "Páscoa";
    map[addDays(easter, 60)] = "Corpo de Deus";
    autoHolidayCache[year] = map;
    return map;
  }

  function setHolidayOverrides(map) {
    holidayOverrides = map || {};
  }

  function getHolidayOverrides() {
    return holidayOverrides;
  }

  // Retourne le nom du férié, ou null si le jour n'est pas férié
  function getHolidayName(dateStr) {
    const autoName = getAutoHolidays(Number(dateStr.slice(0, 4)))[dateStr] || null;
    const ov = holidayOverrides[dateStr];
    if (ov) {
      if (ov.isHoliday === false) return null;
      return ov.name || autoName || "Feriado";
    }
    return autoName;
  }

  function isHoliday(dateStr) {
    return getHolidayName(dateStr) !== null;
  }

  // Liste complète d'une année pour l'écran admin
  function listHolidaysForYear(year) {
    const auto = getAutoHolidays(year);
    const rows = {};
    Object.keys(auto).forEach(function (d) {
      const ov = holidayOverrides[d];
      rows[d] = {
        date: d,
        source: "auto",
        active: !(ov && ov.isHoliday === false),
        name: (ov && ov.isHoliday !== false && ov.name) ? ov.name : auto[d]
      };
    });
    Object.keys(holidayOverrides).forEach(function (d) {
      if (d.slice(0, 4) !== String(year) || rows[d]) return;
      const ov = holidayOverrides[d];
      if (ov.isHoliday === false) return;
      rows[d] = { date: d, source: "manual", active: true, name: ov.name || "Feriado" };
    });
    return Object.keys(rows).sort().map(function (d) { return rows[d]; });
  }

  // Prochain vendredi non férié après fridayStr
  function getNextWorkingFriday(fridayStr) {
    let d = addDays(fridayStr, 7);
    for (let i = 0; i < 12 && isHoliday(d); i++) d = addDays(d, 7);
    return d;
  }

  // Vendredi non férié précédent fridayStr
  function getPreviousWorkingFriday(fridayStr) {
    let d = addDays(fridayStr, -7);
    for (let i = 0; i < 12 && isHoliday(d); i++) d = addDays(d, -7);
    return d;
  }

  // Rotation Al Joumoaa : seuls les vendredis NON fériés comptent.
  // Un vendredi férié est sauté : l'agent prévu y va le vendredi non férié suivant.
  function getDefaultJoumoaaAgent(fridayStr) {
    const order = window.APP_CONFIG.JUMUAH_ORDER || ["rabie", "badr", "abdelmajid", "mouhssine"];
    const anchor = window.APP_CONFIG.JUMUAH_ANCHOR_FRIDAY || "2026-12-11";
    let steps = 0;
    if (fridayStr > anchor) {
      for (let d = anchor; d < fridayStr; d = addDays(d, 7)) {
        if (!isHoliday(d)) steps++;
      }
    } else if (fridayStr < anchor) {
      for (let d = fridayStr; d < anchor; d = addDays(d, 7)) {
        if (!isHoliday(d)) steps--;
      }
    }
    const idx = ((steps % order.length) + order.length) % order.length;
    return order[idx];
  }

  // Le tirage du vendredi est ouvert dès le dimanche précédent (00:00, heure du Maroc),
  // pour que tous les agents voient leurs shifts du lundi au vendredi dès le lundi.
  function isDrawOpenForFriday(fridayStr) {
    const daysBefore = (window.APP_CONFIG && window.APP_CONFIG.FRIDAY_DRAW_DAYS_BEFORE) || 5;
    const openDateStr = addDays(fridayStr, -daysBefore);
    return getMoroccoNowParts().dateStr >= openDateStr;
  }

  // Ancien nom conservé pour compatibilité
  function isThursday09PassedForFriday(fridayStr) {
    return isDrawOpenForFriday(fridayStr);
  }

  function secureRandomInt(max) {
    if (window.crypto && window.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function shuffleArray(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function getLastSlotAgentForPreviousFriday(fridayStr, drawsMap, absencesMap) {
    const prevFriday = getPreviousWorkingFriday(fridayStr);
    const init = window.APP_CONFIG.INITIAL_LAST_FRIDAY_LAST_SLOT;
    if (init && prevFriday === init.fridayDate && !drawsMap[prevFriday]) {
      return init.agentId;
    }
    const prevDraw = drawsMap[prevFriday];
    if (!prevDraw) return null;

    const abs = new Set(absencesMap[prevFriday] || []);
    const activeOrder = (prevDraw.order || []).filter(function (id) {
      return !abs.has(id);
    });
    if (activeOrder.length === 0) return null;
    return activeOrder[activeOrder.length - 1];
  }

  // Historique des créneaux pause-déj des derniers vendredis (hors fériés) :
  // counts[agentId][slot] = nombre de fois où l'agent a eu ce créneau.
  const FAIRNESS_WINDOW = 12; // 12 derniers vendredis = 3 cycles complets de 4
  function getSlotHistory(fridayStr, drawsMap, absencesMap) {
    const dates = Object.keys(drawsMap).filter(function (d) {
      return d < fridayStr && getDayOfWeek(d) === 5 && !isHoliday(d);
    }).sort().slice(-FAIRNESS_WINDOW);
    const counts = {};
    const lastSlot = {};
    dates.forEach(function (d, di) {
      const abs = new Set(absencesMap[d] || []);
      ((drawsMap[d].order) || []).filter(function (id) { return !abs.has(id); }).forEach(function (id, idx) {
        counts[id] = counts[id] || {};
        counts[id][idx + 1] = (counts[id][idx + 1] || 0) + 1;
        if (di === dates.length - 1) lastSlot[id] = idx + 1;
      });
    });
    return { counts: counts, lastSlot: lastSlot };
  }

  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    arr.forEach(function (x, i) {
      permutations(arr.filter(function (_, j) { return j !== i; })).forEach(function (p) {
        out.push([x].concat(p));
      });
    });
    return out;
  }

  // Tirage ÉQUILIBRÉ des créneaux 2..4 :
  // parmi toutes les combinaisons possibles, on ne garde que celles qui répartissent le plus
  // équitablement les créneaux (chacun passe tour à tour 2e, 3e, 4e), puis on tire au sort
  // entre elles. Le dernier créneau n'est jamais donné 2 vendredis d'affilée au même agent.
  function pickBalancedOrder(pool, fridayStr, drawsMap, absencesMap, avoidLastAgentId) {
    if (pool.length <= 1) return pool.slice();
    const hist = getSlotHistory(fridayStr, drawsMap, absencesMap);
    const lastSlotNumber = pool.length + 1;
    let best = Infinity;
    let bestPerms = [];
    permutations(pool).forEach(function (perm) {
      let cost = 0;
      perm.forEach(function (id, idx) {
        const slot = idx + 2;
        const c = (hist.counts[id] && hist.counts[id][slot]) || 0;
        cost += c * c;
        if (hist.lastSlot[id] === slot) cost += 0.5; // évite de répéter le même créneau
        if (slot === lastSlotNumber && id === avoidLastAgentId) cost += 1000;
      });
      if (cost < best - 1e-9) { best = cost; bestPerms = [perm]; }
      else if (Math.abs(cost - best) < 1e-9) { bestPerms.push(perm); }
    });
    return bestPerms[secureRandomInt(bestPerms.length)];
  }

  function buildFridayDraw(fridayStr, drawsMap, absencesMap, overrideJoumoaaId) {
    if (isHoliday(fridayStr)) return null; // vendredi férié : pas de tirage, pas d'Al Joumoaa

    const absSet = new Set(absencesMap[fridayStr] || []);
    const orderCycle = window.APP_CONFIG.JUMUAH_ORDER || ["rabie", "badr", "abdelmajid", "mouhssine"];
    const allAgents = (window.APP_CONFIG.AGENTS || []).map(function (a) { return a.id; });

    let joumoaaAgent = overrideJoumoaaId || getDefaultJoumoaaAgent(fridayStr);
    if (absSet.has(joumoaaAgent)) {
      const startIdx = orderCycle.indexOf(joumoaaAgent);
      for (let step = 1; step <= orderCycle.length; step++) {
        const candidate = orderCycle[(startIdx + step) % orderCycle.length];
        if (!absSet.has(candidate)) {
          joumoaaAgent = candidate;
          break;
        }
      }
    }

    const avoidLastAgentId = getLastSlotAgentForPreviousFriday(fridayStr, drawsMap, absencesMap);
    const remainingPool = allAgents.filter(function (id) {
      return id !== joumoaaAgent && !absSet.has(id);
    });

    const drawnRest = pickBalancedOrder(remainingPool, fridayStr, drawsMap, absencesMap, avoidLastAgentId);

    // Keep full 4-slot order by appending absent agents at the end (clearly marked absent when resolved)
    const absentOthers = allAgents.filter(function (id) {
      return id !== joumoaaAgent && absSet.has(id);
    });

    return {
      fridayDate: fridayStr,
      joumoaaAgent: joumoaaAgent,
      avoidedLastSlotAgent: avoidLastAgentId,
      order: [joumoaaAgent].concat(drawnRest).concat(absentOthers),
      generatedAt: new Date().toISOString(),
      locked: true
    };
  }

  /**
   * Computes the complete schedule for any date string YYYY-MM-DD.
   */
  function getScheduleForDate(dateStr, absencesMap, drawsMap) {
    const dow = getDayOfWeek(dateStr);
    const agentMap = getAgentMap();
    const absIds = absencesMap[dateStr] || [];
    const absSet = new Set(absIds);

    if (dow === 0 || dow === 6) {
      return {
        dateStr: dateStr,
        dayOfWeek: dow,
        type: "weekend",
        assignments: [],
        absentAgents: [],
        drawRecord: null
      };
    }

    // Vendredi férié : shift annulé, Al Joumoaa reporté au vendredi non férié suivant
    if (dow === 5 && isHoliday(dateStr)) {
      const postponed = getDefaultJoumoaaAgent(dateStr);
      return {
        dateStr: dateStr,
        dayOfWeek: dow,
        type: "holiday",
        holidayName: getHolidayName(dateStr),
        drawPending: false,
        joumoaaAgentId: postponed,
        postponedJoumoaaAgentId: postponed,
        nextFridayDate: getNextWorkingFriday(dateStr),
        assignments: [],
        absentAgents: [],
        drawRecord: null
      };
    }

    if (dow >= 1 && dow <= 4) {
      const baseOrder = MON_THU_ORDER[dow];
      const presentOrder = baseOrder.filter(function (id) { return !absSet.has(id); });
      const assignments = presentOrder.map(function (id, idx) {
        const baseSlot = baseOrder.indexOf(id) + 1;
        const effectiveSlot = idx + 1;
        return {
          agent: agentMap[id],
          slotInfo: SLOTS[idx],
          slotNumber: effectiveSlot,
          baseSlotNumber: baseSlot,
          shiftedUp: effectiveSlot < baseSlot,
          isJoumoaa: false
        };
      });
      const absentAgents = baseOrder
        .filter(function (id) { return absSet.has(id); })
        .map(function (id) {
          return {
            agent: agentMap[id],
            baseSlotNumber: baseOrder.indexOf(id) + 1
          };
        });

      return {
        dateStr: dateStr,
        dayOfWeek: dow,
        type: "workday",
        holidayName: getHolidayName(dateStr),
        assignments: assignments,
        absentAgents: absentAgents,
        drawRecord: null
      };
    }

    // Friday (dow === 5)
    const drawRecord = drawsMap[dateStr] || null;
    const defaultJoumoaa = getDefaultJoumoaaAgent(dateStr);

    if (!drawRecord) {
      // Pending Thursday 09:00 draw — show Al Joumoaa holder in Slot 1 + pending slots
      const joumoaaId = absSet.has(defaultJoumoaa)
        ? (window.APP_CONFIG.JUMUAH_ORDER.find(function (id) { return !absSet.has(id); }) || defaultJoumoaa)
        : defaultJoumoaa;
      const avoidLast = getLastSlotAgentForPreviousFriday(dateStr, drawsMap, absencesMap);

      return {
        dateStr: dateStr,
        dayOfWeek: dow,
        type: "friday",
        drawPending: true,
        joumoaaAgentId: joumoaaId,
        avoidedLastSlotAgent: avoidLast,
        assignments: absSet.has(joumoaaId) ? [] : [{
          agent: agentMap[joumoaaId],
          slotInfo: SLOTS[0],
          slotNumber: 1,
          baseSlotNumber: 1,
          shiftedUp: false,
          isJoumoaa: true
        }],
        absentAgents: Array.from(absSet).map(function (id) {
          return { agent: agentMap[id], baseSlotNumber: null };
        }),
        drawRecord: null
      };
    }

    const baseFridayOrder = drawRecord.order || [];
    const presentFriday = baseFridayOrder.filter(function (id) { return !absSet.has(id); });
    const assignments = presentFriday.map(function (id, idx) {
      const baseSlot = baseFridayOrder.indexOf(id) + 1;
      const effectiveSlot = idx + 1;
      return {
        agent: agentMap[id],
        slotInfo: SLOTS[idx],
        slotNumber: effectiveSlot,
        baseSlotNumber: baseSlot,
        shiftedUp: effectiveSlot < baseSlot,
        isJoumoaa: id === drawRecord.joumoaaAgent || (idx === 0 && absSet.has(drawRecord.joumoaaAgent))
      };
    });

    const absentAgents = baseFridayOrder
      .filter(function (id) { return absSet.has(id); })
      .map(function (id) {
        return {
          agent: agentMap[id],
          baseSlotNumber: baseFridayOrder.indexOf(id) + 1
        };
      });

    return {
      dateStr: dateStr,
      dayOfWeek: dow,
      type: "friday",
      drawPending: false,
      joumoaaAgentId: drawRecord.joumoaaAgent,
      avoidedLastSlotAgent: drawRecord.avoidedLastSlotAgent,
      assignments: assignments,
      absentAgents: absentAgents,
      drawRecord: drawRecord
    };
  }

  window.ShiftEngine = {
    SLOTS: SLOTS,
    MON_THU_ORDER: MON_THU_ORDER,
    parseDateUTC: parseDateUTC,
    formatDateUTC: formatDateUTC,
    addDays: addDays,
    getDayOfWeek: getDayOfWeek,
    getMoroccoNowParts: getMoroccoNowParts,
    getMondayOfWeek: getMondayOfWeek,
    getFridayOfWeek: getFridayOfWeek,
    getUpcomingFriday: getUpcomingFriday,
    getDefaultJoumoaaAgent: getDefaultJoumoaaAgent,
    isHoliday: isHoliday,
    getHolidayName: getHolidayName,
    getAutoHolidays: getAutoHolidays,
    listHolidaysForYear: listHolidaysForYear,
    setHolidayOverrides: setHolidayOverrides,
    getHolidayOverrides: getHolidayOverrides,
    getNextWorkingFriday: getNextWorkingFriday,
    getPreviousWorkingFriday: getPreviousWorkingFriday,
    isDrawOpenForFriday: isDrawOpenForFriday,
    isThursday09PassedForFriday: isThursday09PassedForFriday,
    getLastSlotAgentForPreviousFriday: getLastSlotAgentForPreviousFriday,
    buildFridayDraw: buildFridayDraw,
    getScheduleForDate: getScheduleForDate
  };
})();
