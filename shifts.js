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

  function getDefaultJoumoaaAgent(fridayStr) {
    const order = window.APP_CONFIG.JUMUAH_ORDER || ["rabie", "badr", "abdelmajid", "mouhssine"];
    const anchor = window.APP_CONFIG.JUMUAH_ANCHOR_FRIDAY || "2026-12-11";
    const diffDays = Math.round((parseDateUTC(fridayStr) - parseDateUTC(anchor)) / 86400000);
    const diffWeeks = Math.round(diffDays / 7);
    const idx = ((diffWeeks % order.length) + order.length) % order.length;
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
    const prevFriday = addDays(fridayStr, -7);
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

  function buildFridayDraw(fridayStr, drawsMap, absencesMap, overrideJoumoaaId) {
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

    let drawnRest = [];
    if (remainingPool.length <= 1) {
      drawnRest = remainingPool.slice();
    } else {
      const eligibleForLast = remainingPool.filter(function (id) {
        return id !== avoidLastAgentId;
      });
      const chosenLast = eligibleForLast.length > 0
        ? eligibleForLast[secureRandomInt(eligibleForLast.length)]
        : remainingPool[secureRandomInt(remainingPool.length)];
      const middle = shuffleArray(remainingPool.filter(function (id) {
        return id !== chosenLast;
      }));
      drawnRest = middle.concat([chosenLast]);
    }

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
    isDrawOpenForFriday: isDrawOpenForFriday,
    isThursday09PassedForFriday: isThursday09PassedForFriday,
    getLastSlotAgentForPreviousFriday: getLastSlotAgentForPreviousFriday,
    buildFridayDraw: buildFridayDraw,
    getScheduleForDate: getScheduleForDate
  };
})();
