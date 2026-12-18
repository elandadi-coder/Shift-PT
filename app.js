// ============================================================================
// Shifts SRP - PT | Main Application Controller
// ============================================================================

(function () {
  const state = {
    user: null,
    activeTab: "today",
    absencesMap: {},
    drawsMap: {},
    messages: [],
    allProgress: {},
    unreadChatCount: 0,

    // Calendar state
    calView: "week", // "week" | "month"
    calCursorDate: null,
    calAgentFilter: "all",
    selectedDayDetail: null,

    // Chat & Messaging state
    chatView: "team", // "team" | "integrations"
    msgFilter: "all",
    pendingFiles: [],
    replyTo: null,

    // Jobs state
    jobsData: null,

    // Crossword state
    cwView: "play", // "play" | "ranking" | "notebook"
    cwLevel: 1,
    cwPuzzleId: "L1-G1",
    cwActiveWordIdx: 0,
    cwFocusedCell: null, // { r, c }
    cwWrongCells: {}
  };

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, type) {
    const box = el("toast-container");
    if (!box) return;
    const item = document.createElement("div");
    item.className = "toast" + (type ? " toast-" + type : "");
    item.textContent = msg;
    box.appendChild(item);
    setTimeout(function () {
      item.remove();
    }, 3600);
  }

  function getAgent(agentId) {
    return (window.APP_CONFIG.AGENTS || []).find(function (a) { return a.id === agentId; }) || {
      id: agentId,
      name: agentId,
      color: "#046A38",
      initials: String(agentId || "AG").slice(0, 2).toUpperCase(),
      role: "agent"
    };
  }

  function formatDisplayDate(dateStr) {
    const d = window.ShiftEngine.parseDateUTC(dateStr);
    const days = window.I18N.t("days.full");
    const months = window.I18N.t("months");
    return days[d.getUTCDay()] + ", " + d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  // ==================== INIT & AUTH ====================
  async function init() {
    window.I18N.applyDomTranslations();
    bindGlobalEvents();
    startMoroccoClock();
    await window.DataService.getAgents();

    const user = await window.DataService.restoreSession();
    if (user) {
      await onAuthenticated(user);
    } else {
      showAuthScreen();
    }
  }

  function showAuthScreen() {
    el("auth-screen").classList.remove("hidden");
    el("app-shell").classList.add("hidden");

    const live = window.DataService.isLiveMode();
    el("auth-mode-badge").textContent = window.I18N.t(live ? "auth.modeLive" : "auth.modeDemo");
    el("login-form").classList.remove("hidden");
    el("demo-login-box").classList.toggle("hidden", live);

    if (!live) {
      const grid = el("demo-agent-grid");
      grid.innerHTML = (window.APP_CONFIG.AGENTS || []).map(function (a) {
        return (
          '<button type="button" class="demo-agent-btn" data-demo-agent="' + escapeHtml(a.id) + '">' +
            '<span class="avatar-circle" style="background:' + a.color + '">' + escapeHtml(a.initials) + '</span>' +
            '<span>' +
              '<span class="agent-name">' + escapeHtml(a.name) + '</span>' +
              '<span class="agent-role">' + escapeHtml(window.I18N.t("role." + a.role)) + '</span>' +
            '</span>' +
          '</button>'
        );
      }).join("");
    }
  }

  async function onAuthenticated(user) {
    state.user = user;
    el("auth-screen").classList.add("hidden");
    el("app-shell").classList.remove("hidden");

    // Topbar user pill & connection indicator
    el("user-avatar").textContent = user.initials;
    el("user-avatar").style.background = user.color;
    el("user-name").textContent = user.name;
    el("user-role").textContent = window.I18N.t("role." + user.role);

    const live = window.DataService.isLiveMode();
    const pill = el("connection-pill");
    pill.textContent = live ? "LIVE" : "DEMO";
    pill.className = "connection-pill " + (live ? "live" : "demo");

    el("chat-sync-label").textContent = window.I18N.t(live ? "chat.syncLive" : "chat.syncDemo");
    el("chat-sync-label").className = "status-pill " + (live ? "locked" : "pending");

    // Admin visibility
    el("admin-nav-tab").classList.toggle("hidden", user.role !== "admin");

    const nowMa = window.ShiftEngine.getMoroccoNowParts();
    state.calCursorDate = nowMa.dateStr;

    try {
      await loadAllData();
    } catch (dataErr) {
      console.error("loadAllData error:", dataErr);
      await window.DataService.signOut();
      state.user = null;
      showAuthScreen();
      el("login-error").textContent = "Connexion OK mais base incomplète : " +
        ((dataErr && (dataErr.message || dataErr.details)) || dataErr) +
        " — exécutez supabase-setup.sql puis fix-login.sql dans Supabase.";
      el("login-error").classList.remove("hidden");
      return;
    }
    populateStaticSelects();

    // Check Lusophone job offers badge silently
    if (window.JobsService) {
      const jobRes = window.JobsService.fetchFilteredOffers(false);
      const jobBadge = el("jobs-alert-badge");
      if (jobRes.newOffers.length > 0 && jobBadge) {
        jobBadge.textContent = String(jobRes.newOffers.length);
        jobBadge.classList.remove("hidden");
      }
    }

    if (window.JokesUI) {
      window.JokesUI.init({
        getUser: function () { return state.user; },
        getAgent: getAgent,
        escapeHtml: escapeHtml,
        toast: toast,
        formatDisplayDate: formatDisplayDate
      });
    }

    window.DataService.subscribeRealtime({
      onChatChange: async function () {
        const prevIds = new Set(state.messages.map(function (m) { return m.id; }));
        state.messages = await window.DataService.getMessages();
        const fresh = state.messages.filter(function (m) {
          return !prevIds.has(m.id) && m.sender_id !== state.user.id;
        });
        if (fresh.length > 0) {
          const chatVisible = state.activeTab === "chat" && state.chatView === "team" && !document.hidden;
          if (!chatVisible) {
            state.unreadChatCount += fresh.length;
            updateUnreadBadge();
          }
          notifyNewChatMessages(fresh, chatVisible);
        }
        renderChat();
      },
      onScheduleChange: async function () {
        await window.DataService.loadHolidays();
        state.absencesMap = await window.DataService.getAbsencesMap();
        state.drawsMap = await window.DataService.getDrawsMap();
        renderToday();
        renderCalendar();
        if (state.user.role === "admin") renderAdmin();
      },
      onJokesChange: function () {
        if (state.activeTab === "crosswords" && state.cwView === "jokes" && window.JokesUI) window.JokesUI.refresh();
      },
      onProgressChange: async function () {
        state.allProgress = await window.DataService.getAllProgress();
        renderCrosswords();
        renderToday();
      }
    });

    switchTab("today");
  }

  async function loadAllData() {
    await window.DataService.loadHolidays();
    const results = await Promise.all([
      window.DataService.getAbsencesMap(),
      window.DataService.getDrawsMap(),
      window.DataService.getMessages(),
      window.DataService.getAllProgress()
    ]);
    state.absencesMap = results[0];
    state.drawsMap = results[1];
    state.messages = results[2];
    state.allProgress = results[3];

    // Check Thursday 09:00 Morocco auto-draw for this week's Friday
    const nowMa = window.ShiftEngine.getMoroccoNowParts();
    const upcomingFri = window.ShiftEngine.getUpcomingFriday(nowMa.dateStr);
    await window.DataService.ensureFridayDraw(upcomingFri, state.absencesMap, state.drawsMap);
  }

  function populateStaticSelects() {
    const filterSel = el("cal-agent-filter");
    const firstOpt = '<option value="all">' + escapeHtml(window.I18N.t("cal.allAgents")) + '</option>';
    filterSel.innerHTML = firstOpt + (window.APP_CONFIG.AGENTS || []).map(function (a) {
      return '<option value="' + escapeHtml(a.id) + '">' + escapeHtml(a.name) + '</option>';
    }).join("");

    const nbFilter = el("cw-notebook-level-filter");
    nbFilter.innerHTML = '<option value="all">' + escapeHtml(window.I18N.t("cw.allLevels")) + '</option>' +
      window.CrosswordEngine.LEVELS.map(function (l) {
        return '<option value="' + l.level + '">' + escapeHtml(l.title[window.I18N.getLang()] || l.title.pt) + '</option>';
      }).join("");
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach(function (sec) {
      sec.classList.toggle("active", sec.id === "tab-" + tabName);
    });

    if (tabName === "today") renderToday();
    if (tabName === "calendar") renderCalendar();
    if (tabName === "chat") {
      state.unreadChatCount = 0;
      updateUnreadBadge();
      renderChat();
      renderMessagingIntegrations();
    }
    if (tabName === "crosswords") renderCrosswords();
    if (tabName === "jobs") renderJobs(false);
    if (tabName === "admin") renderAdmin();
  }

  const BASE_TITLE = document.title;

  function updateUnreadBadge() {
    const b = el("chat-unread-badge");
    if (state.unreadChatCount > 0) {
      b.textContent = String(state.unreadChatCount);
      b.classList.remove("hidden");
    } else {
      b.classList.add("hidden");
    }
    document.title = (state.unreadChatCount > 0 ? "(" + state.unreadChatCount + ") 💬 " : "") + BASE_TITLE;
  }

  function requestNotifPermission() {
    if (!("Notification" in window)) return Promise.resolve("denied");
    if (Notification.permission !== "default") return Promise.resolve(Notification.permission);
    try {
      const r = Notification.requestPermission();
      return (r && r.then) ? r : Promise.resolve(Notification.permission);
    } catch (e) {
      return Promise.resolve(Notification.permission);
    }
  }

  function updateNotifButton() {
    const btn = el("notif-enable-btn");
    if (!btn) return;
    if (!("Notification" in window)) { btn.classList.add("hidden"); return; }
    const perm = Notification.permission;
    btn.classList.remove("hidden");
    btn.textContent = window.I18N.t(perm === "granted" ? "chat.notifOn" : perm === "denied" ? "chat.notifDenied" : "chat.enableNotif");
    btn.disabled = perm !== "default";
  }

  let notifAudioCtx = null;
  function playNotifSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      notifAudioCtx = notifAudioCtx || new AC();
      const ctx = notifAudioCtx;
      if (ctx.state === "suspended") ctx.resume();
      [880, 1175].forEach(function (freq, i) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + i * 0.13;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.2);
      });
    } catch (e) { /* audio not available */ }
  }

  function notifyNewChatMessages(fresh, chatVisible) {
    const last = fresh[fresh.length - 1];
    const sender = getAgent(last.sender_id);
    const senderName = (sender && sender.name) || last.sender_id;
    const preview = (last.body && last.body.trim()) ? last.body.trim() : window.I18N.t("chat.attachmentMsg");
    const shortPreview = preview.length > 120 ? preview.slice(0, 117) + "…" : preview;

    if (!chatVisible) {
      toast("💬 " + senderName + (fresh.length > 1 ? " (+" + (fresh.length - 1) + ")" : "") + " : " + shortPreview);
      playNotifSound();
    }
    if ("Notification" in window && Notification.permission === "granted" && (document.hidden || !chatVisible)) {
      try {
        const n = new Notification("💬 " + window.I18N.t("chat.newMsgFrom") + " " + senderName, {
          body: shortPreview,
          tag: "srp-pt-chat",
          renotify: true
        });
        n.onclick = function () {
          window.focus();
          switchTab("chat");
          n.close();
        };
      } catch (e) { /* ignore */ }
    }
  }

  function startMoroccoClock() {
    function tick() {
      const p = window.ShiftEngine.getMoroccoNowParts();
      const clockEl = el("morocco-clock");
      if (clockEl) clockEl.textContent = p.timeStr;
    }
    tick();
    setInterval(tick, 1000);
  }

  // ==================== HOLIDAY HELPERS ====================
  function holidayPostponedText(sched) {
    const ag = getAgent(sched.postponedJoumoaaAgentId);
    return window.I18N.t("holiday.postponed", {
      agent: ag ? ag.name : "—",
      date: formatDisplayDate(sched.nextFridayDate)
    });
  }

  function holidayBlockHtml(sched) {
    return '<div class="friday-info-list">' +
      '<div class="friday-slot-row" style="background:var(--pt-red-soft)"><span><strong>🎌 ' + escapeHtml(sched.holidayName) + '</strong></span></div>' +
      '<p class="muted-text" style="margin-top:8px">' + escapeHtml(window.I18N.t("holiday.fridayCancelled", { name: sched.holidayName })) + '</p>' +
      '<p style="margin:6px 0 0;font-weight:700">🕌 ' + escapeHtml(holidayPostponedText(sched)) + '</p>' +
    '</div>';
  }

  // ==================== TODAY TAB ====================
  function renderToday() {
    const nowMa = window.ShiftEngine.getMoroccoNowParts();
    const todayStr = nowMa.dateStr;
    const sched = window.ShiftEngine.getScheduleForDate(todayStr, state.absencesMap, state.drawsMap);

    el("today-date-label").textContent = formatDisplayDate(todayStr);

    const dayBadge = el("today-day-badge");
    if (sched.type === "weekend") {
      dayBadge.textContent = window.I18N.t("cal.weekend");
      dayBadge.className = "day-type-badge weekend";
    } else if (sched.type === "holiday") {
      dayBadge.textContent = "🎌 " + window.I18N.t("holiday.badge");
      dayBadge.className = "day-type-badge weekend";
    } else if (sched.type === "friday") {
      dayBadge.textContent = "Al Joumoaa";
      dayBadge.className = "day-type-badge friday";
    } else {
      dayBadge.textContent = window.I18N.t("days.full")[sched.dayOfWeek];
      dayBadge.className = "day-type-badge workday";
    }

    // My shift card
    const myBox = el("my-today-shift-box");
    if (sched.type === "weekend") {
      myBox.innerHTML = '<p style="font-size:1.05rem;font-weight:700;margin:0">' + escapeHtml(window.I18N.t("today.weekendMsg")) + '</p>';
    } else if (sched.type === "holiday") {
      myBox.innerHTML = '<p style="font-size:1.05rem;font-weight:700;margin:0">🎌 ' + escapeHtml(window.I18N.t("holiday.todayMsg", { name: sched.holidayName })) + '</p>';
    } else {
      const myEntry = sched.assignments.find(function (a) { return a.agent.id === state.user.id; });
      const amAbsent = sched.absentAgents.some(function (a) { return a.agent.id === state.user.id; });

      if (amAbsent) {
        myBox.innerHTML = '<span class="meta-chip absent">' + escapeHtml(window.I18N.t("today.youAreAbsent")) + '</span>';
      } else if (myEntry) {
        myBox.innerHTML =
          '<div class="my-shift-time">' + escapeHtml(myEntry.slotInfo.lunch) + '</div>' +
          '<div class="my-shift-meta">' +
            '<span class="meta-chip">' + escapeHtml(window.I18N.t("today.slotLabel")) + ' #' + myEntry.slotNumber + '</span>' +
            '<span class="meta-chip">' + escapeHtml(window.I18N.t("today.morning")) + ': ' + escapeHtml(myEntry.slotInfo.morning) + '</span>' +
            '<span class="meta-chip">' + escapeHtml(window.I18N.t("today.afternoon")) + ': ' + escapeHtml(myEntry.slotInfo.afternoon) + '</span>' +
            (myEntry.isJoumoaa ? '<span class="meta-chip joumoaa">🕌 ' + escapeHtml(window.I18N.t("today.joumoaaTag")) + '</span>' : '') +
            (myEntry.shiftedUp ? '<span class="meta-chip">' + escapeHtml(window.I18N.t("today.shiftedTag")) + ' (' + myEntry.baseSlotNumber + 'º → ' + myEntry.slotNumber + 'º)</span>' : '') +
          '</div>';
      } else if (sched.drawPending) {
        myBox.innerHTML = '<p class="muted-text" style="font-weight:600">' + escapeHtml(window.I18N.t("friday.pendingInfo")) + '</p>';
      }
    }

    // Team shifts grid
    const teamGrid = el("today-team-grid");
    if (sched.type === "weekend") {
      teamGrid.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("today.weekendMsg")) + '</p>';
    } else if (sched.type === "holiday") {
      teamGrid.innerHTML = holidayBlockHtml(sched);
    } else {
      let cardsHtml = sched.assignments.map(function (item) {
        const isMe = item.agent.id === state.user.id;
        return (
          '<div class="agent-shift-card ' + (isMe ? "is-me" : "") + '">' +
            '<div class="agent-card-top">' +
              '<div class="agent-id-row">' +
                '<span class="avatar-circle" style="background:' + item.agent.color + '">' + escapeHtml(item.agent.initials) + '</span>' +
                '<strong>' + escapeHtml(item.agent.name) + (isMe ? ' (' + escapeHtml(window.I18N.t("today.meTag")) + ')' : '') + '</strong>' +
              '</div>' +
              '<span class="slot-order-badge">' + item.slotNumber + 'º</span>' +
            '</div>' +
            '<div class="agent-lunch-time">' + escapeHtml(item.slotInfo.lunch) + '</div>' +
            '<div class="agent-work-hours">' + escapeHtml(item.slotInfo.morning) + ' / ' + escapeHtml(item.slotInfo.afternoon) + '</div>' +
            (item.isJoumoaa ? '<span class="agent-tag joumoaa">🕌 ' + escapeHtml(window.I18N.t("today.joumoaaTag")) + '</span>' : '') +
            (item.shiftedUp ? '<span class="agent-tag shifted">↑ ' + item.baseSlotNumber + 'º → ' + item.slotNumber + 'º</span>' : '') +
          '</div>'
        );
      }).join("");

      cardsHtml += sched.absentAgents.map(function (item) {
        return (
          '<div class="agent-shift-card is-absent">' +
            '<div class="agent-card-top">' +
              '<div class="agent-id-row">' +
                '<span class="avatar-circle" style="background:' + item.agent.color + '">' + escapeHtml(item.agent.initials) + '</span>' +
                '<strong>' + escapeHtml(item.agent.name) + '</strong>' +
              '</div>' +
              '<span class="slot-order-badge">—</span>' +
            '</div>' +
            '<div class="agent-lunch-time">' + escapeHtml(window.I18N.t("today.absentTag")) + '</div>' +
            '<span class="agent-tag absent">' + escapeHtml(window.I18N.t("today.absentTag")) + '</span>' +
          '</div>'
        );
      }).join("");

      teamGrid.innerHTML = cardsHtml;
    }

    // Friday Al Joumoaa widget
    const friDate = window.ShiftEngine.getUpcomingFriday(todayStr);
    const friSched = window.ShiftEngine.getScheduleForDate(friDate, state.absencesMap, state.drawsMap);
    const statusPill = el("friday-draw-status-pill");
    if (friSched.type === "holiday") {
      statusPill.textContent = "🎌 " + window.I18N.t("holiday.pill");
      statusPill.className = "status-pill pending";
    } else {
      statusPill.textContent = window.I18N.t(friSched.drawPending ? "friday.pending" : "friday.locked");
      statusPill.className = "status-pill " + (friSched.drawPending ? "pending" : "locked");
    }

    const joumoaaAgent = getAgent(friSched.joumoaaAgentId);
    const avoidedAgent = friSched.avoidedLastSlotAgent ? getAgent(friSched.avoidedLastSlotAgent) : null;

    let friBody = '<p class="muted-text" style="margin-bottom:10px">' +
      escapeHtml(window.I18N.t("friday.nextDate")) + ': <strong>' + escapeHtml(formatDisplayDate(friDate)) + '</strong></p>';

    if (friSched.type === "holiday") {
      friBody += holidayBlockHtml(friSched);
    } else if (friSched.drawPending) {
      friBody +=
        '<div class="friday-info-list">' +
          '<div class="friday-slot-row first"><span>1º · ' + escapeHtml(window.ShiftEngine.SLOTS[0].lunch) + ' (' + escapeHtml(window.I18N.t("friday.joumoaaFirst")) + ')</span><strong>🕌 ' + escapeHtml(joumoaaAgent.name) + '</strong></div>' +
          (avoidedAgent ? '<div class="friday-slot-row"><span>🛡️ ' + escapeHtml(window.I18N.t("friday.avoidedRule")) + '</span><strong>' + escapeHtml(avoidedAgent.name) + '</strong></div>' : '') +
          '<p class="muted-text">' + escapeHtml(window.I18N.t("friday.pendingInfo")) + '</p>' +
        '</div>';
    } else {
      friBody += '<div class="friday-info-list">' + friSched.assignments.map(function (a) {
        return '<div class="friday-slot-row ' + (a.isJoumoaa ? "first" : "") + '">' +
          '<span>' + a.slotNumber + 'º · ' + escapeHtml(a.slotInfo.lunch) + '</span>' +
          '<strong>' + (a.isJoumoaa ? "🕌 " : "") + escapeHtml(a.agent.name) + '</strong>' +
        '</div>';
      }).join("") + '</div>';
    }
    el("friday-widget-body").innerHTML = friBody;

    // Quick Crossword summary
    const myProg = state.allProgress[state.user.id] || { solved_puzzles: [], words_solved: 0, score: 0, highest_level: 1 };
    el("today-crossword-summary").innerHTML =
      '<div class="my-shift-meta">' +
        '<span class="meta-chip">🏆 ' + escapeHtml(window.I18N.t("cw.colScore")) + ': ' + myProg.score + '</span>' +
        '<span class="meta-chip">🧩 ' + escapeHtml(window.I18N.t("cw.colGrids")) + ': ' + (myProg.solved_puzzles || []).length + ' / ' + window.CrosswordEngine.PUZZLES.length + '</span>' +
        '<span class="meta-chip">📘 ' + escapeHtml(window.I18N.t("cw.colWords")) + ': ' + (myProg.words_solved || 0) + '</span>' +
      '</div>';

    // Reference matrix Mon-Fri (Friday = result of the draw, available from Sunday)
    const daysShort = window.I18N.t("days.short");
    const matrixFriDate = window.ShiftEngine.getUpcomingFriday(todayStr);
    const matrixFri = window.ShiftEngine.getScheduleForDate(matrixFriDate, state.absencesMap, state.drawsMap);
    let matrixHtml = '<table class="mini-matrix-table"><thead><tr><th>' + escapeHtml(window.I18N.t("today.slotLabel")) + '</th>' +
      '<th>' + escapeHtml(daysShort[1]) + '</th><th>' + escapeHtml(daysShort[2]) + '</th><th>' + escapeHtml(daysShort[3]) + '</th><th>' + escapeHtml(daysShort[4]) + '</th>' +
      '<th>🕌 ' + escapeHtml(daysShort[5]) + '</th></tr></thead><tbody>';
    for (let s = 0; s < 4; s++) {
      matrixHtml += '<tr><td><strong>' + window.ShiftEngine.SLOTS[s].lunch + '</strong></td>';
      for (let d = 1; d <= 4; d++) {
        const ag = getAgent(window.ShiftEngine.MON_THU_ORDER[d][s]);
        matrixHtml += '<td style="' + (ag.id === state.user.id ? "background:var(--pt-green-soft);font-weight:700" : "") + '">' + escapeHtml(ag.name) + '</td>';
      }
      const friA = matrixFri.assignments.find(function (a) { return a.slotNumber === s + 1; });
      if (matrixFri.type === "holiday") {
        matrixHtml += '<td class="muted-text">' + (s === 0 ? '🎌 ' + escapeHtml(window.I18N.t("holiday.matrixCell")) : '—') + '</td>';
      } else if (friA && friA.agent) {
        matrixHtml += '<td style="' + (friA.agent.id === state.user.id ? "background:var(--pt-green-soft);font-weight:700" : "") + '">' +
          (friA.isJoumoaa ? "🕌 " : "") + escapeHtml(friA.agent.name) + '</td>';
      } else {
        matrixHtml += '<td class="muted-text">…</td>';
      }
      matrixHtml += '</tr>';
    }
    matrixHtml += '</tbody></table>';
    el("standard-matrix-mini").innerHTML = matrixHtml;
  }

  // ==================== CALENDAR TAB ====================
  function renderCalendar() {
    const container = el("calendar-container");
    const todayStr = window.ShiftEngine.getMoroccoNowParts().dateStr;
    const months = window.I18N.t("months");
    const daysShort = window.I18N.t("days.short");

    if (state.calView === "week") {
      const mondayStr = window.ShiftEngine.getMondayOfWeek(state.calCursorDate);
      const sundayStr = window.ShiftEngine.addDays(mondayStr, 6);
      el("cal-period-label").textContent = mondayStr + " → " + sundayStr;

      let html = '<div class="week-grid">';
      for (let i = 0; i < 7; i++) {
        const dStr = window.ShiftEngine.addDays(mondayStr, i);
        const sched = window.ShiftEngine.getScheduleForDate(dStr, state.absencesMap, state.drawsMap);
        const dObj = window.ShiftEngine.parseDateUTC(dStr);
        const isToday = dStr === todayStr;

        html += '<div class="week-day-col ' + (isToday ? "is-today" : "") + ' ' + (sched.type === "weekend" ? "is-weekend" : "") + '">';
        html += '<div class="week-day-header"><span>' + escapeHtml(daysShort[dObj.getUTCDay()]) + ' ' + dObj.getUTCDate() + '</span>' +
          (sched.type === "friday" ? '<span>🕌</span>' : (sched.type === "holiday" || sched.holidayName ? '<span>🎌</span>' : '')) + '</div>';

        if (sched.type === "weekend") {
          html += '<p class="muted-text">' + escapeHtml(window.I18N.t("cal.weekend")) + '</p>';
        } else if (sched.type === "holiday") {
          html += '<p class="muted-text" style="font-weight:700">🎌 ' + escapeHtml(sched.holidayName) + '</p>' +
            '<p class="muted-text" style="font-size:0.75rem">' + escapeHtml(holidayPostponedText(sched)) + '</p>';
        } else {
          const filtered = sched.assignments.filter(function (a) {
            return state.calAgentFilter === "all" || a.agent.id === state.calAgentFilter;
          });
          html += filtered.map(function (a) {
            const hl = a.agent.id === state.user.id || state.calAgentFilter === a.agent.id;
            return '<div class="week-slot-item ' + (hl ? "highlight-agent" : "") + '">' +
              '<span class="w-time">' + escapeHtml(a.slotInfo.lunch) + '</span>' +
              '<span>' + a.slotNumber + 'º · ' + escapeHtml(a.agent.name) + (a.isJoumoaa ? " 🕌" : "") + (a.shiftedUp ? " ↑" : "") + '</span>' +
            '</div>';
          }).join("");

          if (sched.drawPending) {
            html += '<p class="muted-text" style="font-size:0.75rem">' + escapeHtml(window.I18N.t("cal.pendingDraw")) + '</p>';
          }
          sched.absentAgents.forEach(function (ab) {
            if (state.calAgentFilter === "all" || ab.agent.id === state.calAgentFilter) {
              html += '<div class="week-slot-item" style="background:var(--pt-red-soft)">' +
                '<span>' + escapeHtml(ab.agent.name) + ' · ' + escapeHtml(window.I18N.t("today.absentTag")) + '</span></div>';
            }
          });
        }
        html += '</div>';
      }
      html += '</div>';
      container.innerHTML = html;
    } else {
      // Month View
      const cur = window.ShiftEngine.parseDateUTC(state.calCursorDate);
      const year = cur.getUTCFullYear();
      const month = cur.getUTCMonth();
      el("cal-period-label").textContent = months[month] + " " + year;

      const firstOfMonth = window.ShiftEngine.formatDateUTC(new Date(Date.UTC(year, month, 1)));
      const gridStart = window.ShiftEngine.getMondayOfWeek(firstOfMonth);

      let html = '<div class="month-grid-headers">' +
        [1, 2, 3, 4, 5, 6, 0].map(function (dow) {
          return '<div>' + escapeHtml(daysShort[dow]) + '</div>';
        }).join("") +
        '</div><div class="month-grid">';

      for (let i = 0; i < 42; i++) {
        const dStr = window.ShiftEngine.addDays(gridStart, i);
        const dObj = window.ShiftEngine.parseDateUTC(dStr);
        const inMonth = dObj.getUTCMonth() === month;
        const sched = window.ShiftEngine.getScheduleForDate(dStr, state.absencesMap, state.drawsMap);
        const isToday = dStr === todayStr;

        html += '<div class="month-cell ' + (!inMonth ? "other-month" : "") + ' ' + (isToday ? "is-today" : "") + ' ' + (sched.type === "weekend" ? "is-weekend" : "") + '" data-cal-date="' + dStr + '">';
        html += '<div class="month-cell-top"><span>' + dObj.getUTCDate() + '</span>' + (sched.type === "friday" ? '<span>🕌</span>' : (sched.type === "holiday" || sched.holidayName ? '<span>🎌</span>' : '')) + '</div>';

        if (sched.type === "weekend") {
          html += '<span class="muted-text" style="font-size:0.7rem">' + escapeHtml(window.I18N.t("cal.weekend")) + '</span>';
        } else if (sched.type === "holiday") {
          html += '<span class="month-pill" style="background:var(--pt-red-soft);color:var(--pt-red-dark)">' + escapeHtml(sched.holidayName) + '</span>';
        } else {
          const targetAgent = state.calAgentFilter === "all" ? state.user.id : state.calAgentFilter;
          const entry = sched.assignments.find(function (a) { return a.agent.id === targetAgent; });
          const isAbsent = sched.absentAgents.some(function (a) { return a.agent.id === targetAgent; });

          if (isAbsent) {
            html += '<span class="month-pill" style="background:var(--pt-red-soft);color:var(--pt-red-dark)">' + escapeHtml(getAgent(targetAgent).name + ": " + window.I18N.t("today.absentTag")) + '</span>';
          } else if (entry) {
            html += '<span class="month-pill ' + (entry.isJoumoaa ? "joumoaa" : "mine") + '">' + escapeHtml(entry.agent.name + ": " + entry.slotInfo.lunch) + '</span>';
          } else if (sched.drawPending) {
            html += '<span class="month-pill">' + escapeHtml(window.I18N.t("cal.pendingDraw")) + '</span>';
          }
          if (state.calAgentFilter === "all" && !sched.drawPending) {
            sched.assignments.slice(0, 2).forEach(function (a) {
              if (a.agent.id !== targetAgent) {
                html += '<span class="month-pill">' + escapeHtml(a.agent.initials + " " + a.slotInfo.lunch.split(" ")[0]) + '</span>';
              }
            });
          }
        }
        html += '</div>';
      }
      html += '</div>';
      container.innerHTML = html;
    }

    renderDayDetailCard();
  }

  function renderDayDetailCard() {
    const box = el("calendar-day-detail");
    if (!state.selectedDayDetail) {
      box.classList.add("hidden");
      return;
    }
    const sched = window.ShiftEngine.getScheduleForDate(state.selectedDayDetail, state.absencesMap, state.drawsMap);
    box.classList.remove("hidden");
    let html = '<div class="card-header-row"><h3>' + escapeHtml(window.I18N.t("cal.dayDetail")) + ' · ' + escapeHtml(formatDisplayDate(state.selectedDayDetail)) + '</h3>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="close-day-detail">✕</button></div>';

    if (sched.type === "weekend") {
      html += '<p class="muted-text">' + escapeHtml(window.I18N.t("today.weekendMsg")) + '</p>';
    } else if (sched.type === "holiday") {
      html += holidayBlockHtml(sched);
    } else {
      if (sched.holidayName) {
        html += '<p class="muted-text">🎌 ' + escapeHtml(sched.holidayName) + '</p>';
      }
      html += '<div class="friday-info-list">' +
        sched.assignments.map(function (a) {
          return '<div class="friday-slot-row ' + (a.isJoumoaa ? "first" : "") + '">' +
            '<span>' + a.slotNumber + 'º · <strong>' + escapeHtml(a.agent.name) + '</strong>' + (a.isJoumoaa ? " 🕌 Al Joumoaa" : "") + (a.shiftedUp ? " (↑ " + a.baseSlotNumber + "º)" : "") + '</span>' +
            '<span>' + escapeHtml(a.slotInfo.lunch) + ' (' + escapeHtml(a.slotInfo.morning) + ' / ' + escapeHtml(a.slotInfo.afternoon) + ')</span>' +
          '</div>';
        }).join("") +
        sched.absentAgents.map(function (ab) {
          return '<div class="friday-slot-row" style="background:var(--pt-red-soft)"><span><strong>' + escapeHtml(ab.agent.name) + '</strong></span><span>' + escapeHtml(window.I18N.t("today.absentTag")) + '</span></div>';
        }).join("") +
      '</div>';
      if (sched.drawPending) {
        html += '<p class="muted-text" style="margin-top:8px">' + escapeHtml(window.I18N.t("friday.pendingInfo")) + '</p>';
      }
    }
    box.innerHTML = html;
  }

  // ==================== PRIVATE CHAT TAB ====================
  function renderChat() {
    updateNotifButton();
    el("chat-members-list").innerHTML = (window.APP_CONFIG.AGENTS || []).map(function (a) {
      return '<div class="chat-member-item">' +
        '<span style="display:flex;align-items:center;gap:8px">' +
          '<span class="avatar-circle" style="background:' + a.color + '">' + escapeHtml(a.initials) + '</span>' +
          escapeHtml(a.name) +
        '</span>' +
        '<span class="muted-text">' + escapeHtml(window.I18N.t("role." + a.role)) + '</span>' +
      '</div>';
    }).join("");

    // Recent files sidebar
    const allFiles = [];
    state.messages.forEach(function (m) {
      (m.attachments || []).forEach(function (att) {
        allFiles.push({ att: att, sender: getAgent(m.sender_id).name, at: m.created_at });
      });
    });
    const filesBox = el("chat-recent-files");
    if (allFiles.length === 0) {
      filesBox.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("chat.noFiles")) + '</p>';
    } else {
      filesBox.innerHTML = allFiles.slice(-15).reverse().map(function (f) {
        return '<a class="recent-file-link" href="' + escapeHtml(f.att.url || "#") + '" download="' + escapeHtml(f.att.name) + '" target="_blank" rel="noopener">' +
          '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📄 ' + escapeHtml(f.att.name) + '</span>' +
          '<span class="muted-text">' + escapeHtml(f.sender) + '</span>' +
        '</a>';
      }).join("");
    }

    // Messages stream
    const msgBox = el("chat-messages");
    if (state.messages.length === 0) {
      msgBox.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("chat.noMessages")) + '</p>';
      return;
    }

    msgBox.innerHTML = state.messages.map(function (m) {
      const sender = getAgent(m.sender_id);
      const mine = m.sender_id === state.user.id;
      const timeStr = new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      let attHtml = "";
      if (m.attachments && m.attachments.length > 0) {
        attHtml = '<div class="chat-attachment">' + m.attachments.map(function (att) {
          const isImg = att.type && att.type.indexOf("image/") === 0 && att.url;
          const kb = Math.max(1, Math.round((att.size || 0) / 1024));
          return (isImg ? '<img src="' + escapeHtml(att.url) + '" alt="' + escapeHtml(att.name) + '" />' : "") +
            '<a class="file-chip" href="' + escapeHtml(att.url || "#") + '" download="' + escapeHtml(att.name) + '" target="_blank" rel="noopener">' +
              '📎 ' + escapeHtml(att.name) + ' <span class="muted-text">(' + kb + ' KB)</span>' +
            '</a>';
        }).join("") + '</div>';
      }

      const reactionsHtml = ["👍", "❤️", "😂", "👏"].map(function (em) {
        const users = (m.reactions && m.reactions[em]) || [];
        return '<button type="button" class="react-btn" data-react-msg="' + escapeHtml(m.id) + '" data-react-emoji="' + em + '">' +
          em + (users.length > 0 ? " " + users.length : "") +
        '</button>';
      }).join("");

      return '<div class="chat-msg ' + (mine ? "mine" : "") + '">' +
        '<div class="chat-msg-meta">' +
          '<strong style="color:' + sender.color + '">' + escapeHtml(sender.name) + '</strong>' +
          '<span>' + escapeHtml(timeStr) + '</span>' +
        '</div>' +
        '<div class="chat-bubble">' +
          (m.reply_preview ? '<div class="chat-quote">' + escapeHtml(m.reply_preview) + '</div>' : '') +
          (m.body ? '<div>' + escapeHtml(m.body) + '</div>' : '') +
          attHtml +
        '</div>' +
        '<div class="chat-msg-actions">' +
          reactionsHtml +
          '<button type="button" class="react-btn" data-reply-msg="' + escapeHtml(m.id) + '">↩ ' + escapeHtml(window.I18N.t("chat.reply")) + '</button>' +
        '</div>' +
      '</div>';
    }).join("");

    msgBox.scrollTop = msgBox.scrollHeight;
  }

  function renderPendingFiles() {
    const bar = el("chat-pending-files");
    if (state.pendingFiles.length === 0) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      return;
    }
    bar.classList.remove("hidden");
    bar.innerHTML = state.pendingFiles.map(function (f, idx) {
      return '<span>📎 ' + escapeHtml(f.name) + ' <button type="button" class="btn-icon" data-remove-file="' + idx + '">✕</button></span>';
    }).join("");
  }

  // ==================== CROSSWORDS TAB ====================
  function getMyProgress() {
    return state.allProgress[state.user.id] || {
      agent_id: state.user.id,
      solved_puzzles: [],
      puzzle_states: {},
      words_solved: 0,
      score: 0,
      highest_level: 1
    };
  }

  function renderCrosswords() {
    document.querySelectorAll("[data-cw-view]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-cw-view") === state.cwView);
    });
    document.querySelectorAll(".cw-view").forEach(function (v) {
      v.classList.toggle("active", v.id === "cw-view-" + state.cwView);
      v.classList.toggle("hidden", v.id !== "cw-view-" + state.cwView);
    });

    if (state.cwView === "play") renderCwPlay();
    if (state.cwView === "ranking") renderCwRanking();
    if (state.cwView === "notebook") renderCwNotebook();
    if (state.cwView === "jokes" && window.JokesUI) window.JokesUI.render();
  }

  function renderCwPlay() {
    const prog = getMyProgress();
    const solvedIds = prog.solved_puzzles || [];
    const lang = window.I18N.getLang();

    // Levels bar
    el("cw-levels-bar").innerHTML = window.CrosswordEngine.LEVELS.map(function (lvl) {
      const unlocked = window.CrosswordEngine.isLevelUnlocked(lvl.level, solvedIds);
      const puzzles = window.CrosswordEngine.getPuzzlesByLevel(lvl.level);
      const solvedCount = puzzles.filter(function (p) { return solvedIds.indexOf(p.id) !== -1; }).length;
      const prevMeta = lvl.level > 1 ? window.CrosswordEngine.getLevelMeta(lvl.level - 1) : null;
      const prevTotal = lvl.level > 1 ? window.CrosswordEngine.getPuzzlesByLevel(lvl.level - 1).length : 0;

      return '<button type="button" class="cw-level-card ' + (state.cwLevel === lvl.level ? "active" : "") + ' ' + (!unlocked ? "locked" : "") + '" data-cw-level="' + lvl.level + '" ' + (!unlocked ? "disabled" : "") + '>' +
        '<span class="lvl-tag">' + escapeHtml(lvl.code) + (unlocked ? "" : " 🔒") + '</span>' +
        '<span class="lvl-name">' + escapeHtml(lvl.title[lang] || lvl.title.pt) + '</span>' +
        '<span class="lvl-meta">' +
          (unlocked
            ? (solvedCount + '/' + puzzles.length + ' ' + escapeHtml(window.I18N.t("cw.solvedBadge")))
            : escapeHtml(window.I18N.t("cw.lockedLevel", { req: prevMeta.requiredToAdvance, total: prevTotal }))) +
        '</span>' +
      '</button>';
    }).join("");

    // Current level sidebar
    const lvlMeta = window.CrosswordEngine.getLevelMeta(state.cwLevel);
    const lvlPuzzles = window.CrosswordEngine.getPuzzlesByLevel(state.cwLevel);
    const solvedInLvl = lvlPuzzles.filter(function (p) { return solvedIds.indexOf(p.id) !== -1; }).length;

    el("cw-current-level-title").textContent = lvlMeta.title[lang] || lvlMeta.title.pt;
    el("cw-level-progress-text").textContent = window.I18N.t("cw.gridProgress", {
      solved: solvedInLvl,
      total: lvlPuzzles.length,
      req: lvlMeta.requiredToAdvance
    });
    el("cw-level-progress-fill").style.width = Math.round((solvedInLvl / lvlPuzzles.length) * 100) + "%";

    el("cw-puzzle-list").innerHTML = lvlPuzzles.map(function (p) {
      const isSolved = solvedIds.indexOf(p.id) !== -1;
      return '<button type="button" class="cw-puzzle-btn ' + (p.id === state.cwPuzzleId ? "active" : "") + ' ' + (isSolved ? "solved" : "") + '" data-cw-puzzle="' + p.id + '">' +
        '<span>' + p.index + '. ' + escapeHtml(p.title) + '</span>' +
        '<span>' + (isSolved ? "✅" : p.words.length + "p") + '</span>' +
      '</button>';
    }).join("");

    // Active Puzzle Board
    const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
    const pState = (prog.puzzle_states && prog.puzzle_states[puzzle.id]) || { inputs: {}, hints: 0, solved: false };
    const inputs = pState.inputs || {};
    const gridModel = window.CrosswordEngine.buildCellModel(puzzle);

    el("cw-puzzle-badge").textContent = lvlMeta.code + " · #" + puzzle.index;
    el("cw-puzzle-title").textContent = puzzle.title + (solvedIds.indexOf(puzzle.id) !== -1 ? " ✅" : "");
    el("cw-puzzle-theme").textContent = lvlMeta.desc[lang] || lvlMeta.desc.pt;

    const activeWord = puzzle.words[state.cwActiveWordIdx] || puzzle.words[0];
    const activeCells = new Set();
    if (activeWord) {
      const dr = activeWord.dir === "down" ? 1 : 0;
      const dc = activeWord.dir === "across" ? 1 : 0;
      for (let i = 0; i < activeWord.answer.length; i++) {
        activeCells.add((activeWord.row + i * dr) + "," + (activeWord.col + i * dc));
      }
    }

    const gridEl = el("cw-grid");
    gridEl.style.gridTemplateColumns = "repeat(" + puzzle.cols + ", auto)";

    let gridHtml = "";
    for (let r = 0; r < puzzle.rows; r++) {
      for (let c = 0; c < puzzle.cols; c++) {
        const cell = gridModel[r][c];
        const key = r + "," + c;
        if (cell.type === "block") {
          gridHtml += '<div class="cw-cell cw-cell-block"></div>';
        } else {
          const val = inputs[key] || "";
          const inWord = activeCells.has(key);
          const isFocused = state.cwFocusedCell && state.cwFocusedCell.r === r && state.cwFocusedCell.c === c;
          const isWrong = !!state.cwWrongCells[key];
          const wordSolvedHere = cell.words.some(function (ref) {
            return window.CrosswordEngine.isWordSolved(puzzle, puzzle.words[ref.wordIndex], inputs);
          });
          const numBadge = cell.number ? '<span class="cw-cell-num">' + cell.number + '</span>' : "";
          gridHtml += '<div class="cw-cell cw-cell-letter ' + (inWord ? "in-word " : "") + (isFocused ? "focused " : "") + (wordSolvedHere ? "correct " : "") + (isWrong ? "wrong " : "") + '">' +
            numBadge +
            '<input type="text" maxlength="1" data-cw-r="' + r + '" data-cw-c="' + c + '" value="' + escapeHtml(val) + '" autocomplete="off" spellcheck="false" />' +
          '</div>';
        }
      }
    }
    gridEl.innerHTML = gridHtml;

    // Active clue inspector (never reveals answer until solved!)
    if (activeWord) {
      const dirLabel = activeWord.dir === "across" ? "→" : "↓";
      const solvedNow = window.CrosswordEngine.isWordSolved(puzzle, activeWord, inputs);
      el("cw-active-clue-box").innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
          '<strong>' + activeWord.number + ' ' + dirLabel + ' · ' + escapeHtml(activeWord.clue) + ' (' + activeWord.answer.length + ')</strong>' +
          '<button type="button" class="btn btn-outline btn-sm" id="cw-speak-active" ' + (solvedNow ? "" : "disabled") + '>' + escapeHtml(window.I18N.t("cw.listen")) + '</button>' +
        '</div>' +
        (solvedNow
          ? '<p style="margin:8px 0 0;font-size:0.86rem"><strong>' + escapeHtml(activeWord.display) + '</strong> (' + escapeHtml(activeWord.pos) + ') — FR: ' + escapeHtml(activeWord.fr) + ' · EN: ' + escapeHtml(activeWord.en) + '<br/><em>"' + escapeHtml(activeWord.ex) + '"</em></p>'
          : '<p class="muted-text" style="margin:6px 0 0">' + escapeHtml(window.I18N.t("cw.clickCell")) + '</p>');
    }

    // Separate Horizontalement (across) & Verticalement (down) clue columns — answers hidden until solved
    function renderClueItem(w, idx) {
      const solvedW = window.CrosswordEngine.isWordSolved(puzzle, w, inputs);
      return '<div class="cw-clue-item ' + (idx === state.cwActiveWordIdx ? "active " : "") + (solvedW ? "solved" : "") + '" data-select-word="' + idx + '">' +
        '<span><strong class="cw-clue-num">' + w.number + '.</strong> ' + escapeHtml(w.clue) + '</span>' +
        '<span class="cw-clue-len">' + (solvedW ? "✓" : w.answer.length + "L") + '</span>' +
      '</div>';
    }

    const acrossHtml = [];
    const downHtml = [];
    puzzle.words.forEach(function (w, idx) {
      if (w.dir === "across") acrossHtml.push(renderClueItem(w, idx));
      else downHtml.push(renderClueItem(w, idx));
    });
    el("cw-clues-across").innerHTML = acrossHtml.join("");
    el("cw-clues-down").innerHTML = downHtml.join("");

    // Re-focus input cell if user was typing
    if (state.cwFocusedCell) {
      const targetInput = gridEl.querySelector('input[data-cw-r="' + state.cwFocusedCell.r + '"][data-cw-c="' + state.cwFocusedCell.c + '"]');
      if (targetInput && document.activeElement !== targetInput) {
        targetInput.focus();
        targetInput.select();
      }
    }
  }

  async function persistCrosswordState(puzzleId, inputs, hintsDelta, justSolvedWordCount) {
    const prog = Object.assign({}, getMyProgress());
    prog.puzzle_states = Object.assign({}, prog.puzzle_states || {});
    const prev = prog.puzzle_states[puzzleId] || { inputs: {}, hints: 0, solved: false };
    const puzzle = window.CrosswordEngine.getPuzzleById(puzzleId);
    const solvedNow = window.CrosswordEngine.isPuzzleSolved(puzzle, inputs);

    prog.puzzle_states[puzzleId] = {
      inputs: inputs,
      hints: (prev.hints || 0) + (hintsDelta || 0),
      solved: prev.solved || solvedNow
    };

    const solvedSet = new Set(prog.solved_puzzles || []);
    if (solvedNow) solvedSet.add(puzzleId);
    prog.solved_puzzles = Array.from(solvedSet);

    // Recompute score & total solved words deterministically from all puzzle_states
    let totalWords = 0;
    let totalScore = 0;
    window.CrosswordEngine.PUZZLES.forEach(function (p) {
      const st = prog.puzzle_states[p.id];
      if (!st) return;
      let pWords = 0;
      p.words.forEach(function (w) {
        if (window.CrosswordEngine.isWordSolved(p, w, st.inputs || {})) {
          pWords++;
        }
      });
      totalWords += pWords;
      totalScore += pWords * (10 * p.level);
      if (solvedSet.has(p.id)) {
        const bonus = Math.max(0, (30 * p.level) - (st.hints || 0) * 5);
        totalScore += bonus;
      }
    });

    prog.words_solved = totalWords;
    prog.score = totalScore;
    let maxLvl = 1;
    for (let l = 2; l <= 4; l++) {
      if (window.CrosswordEngine.isLevelUnlocked(l, prog.solved_puzzles)) maxLvl = l;
    }
    prog.highest_level = maxLvl;

    state.allProgress[state.user.id] = prog;
    await window.DataService.saveMyProgress(prog);

    if (!prev.solved && solvedNow) {
      toast(window.I18N.t("cw.congrats"), "success");
    }
  }

  function renderCwRanking() {
    const rows = (window.APP_CONFIG.AGENTS || []).map(function (ag) {
      const p = state.allProgress[ag.id] || { solved_puzzles: [], words_solved: 0, score: 0, highest_level: 1 };
      return {
        agent: ag,
        score: p.score || 0,
        grids: (p.solved_puzzles || []).length,
        words: p.words_solved || 0,
        level: p.highest_level || 1
      };
    }).sort(function (a, b) {
      return b.score - a.score || b.grids - a.grids || b.words - a.words;
    });

    const medals = ["🥇", "🥈", "🥉", "4º"];
    el("cw-ranking-table").innerHTML =
      '<table class="ranking-table">' +
        '<thead><tr>' +
          '<th>#</th>' +
          '<th>' + escapeHtml(window.I18N.t("cw.colAgent")) + '</th>' +
          '<th>' + escapeHtml(window.I18N.t("cw.colLevel")) + '</th>' +
          '<th>' + escapeHtml(window.I18N.t("cw.colGrids")) + '</th>' +
          '<th>' + escapeHtml(window.I18N.t("cw.colWords")) + '</th>' +
          '<th>' + escapeHtml(window.I18N.t("cw.colScore")) + '</th>' +
        '</tr></thead><tbody>' +
        rows.map(function (r, idx) {
          const isMe = r.agent.id === state.user.id;
          return '<tr style="' + (isMe ? "background:var(--pt-green-soft);font-weight:700" : "") + '">' +
            '<td>' + medals[idx] + '</td>' +
            '<td><span class="avatar-circle" style="background:' + r.agent.color + ';margin-right:8px">' + escapeHtml(r.agent.initials) + '</span>' + escapeHtml(r.agent.name) + '</td>' +
            '<td>Nível ' + r.level + '</td>' +
            '<td>' + r.grids + ' / ' + window.CrosswordEngine.PUZZLES.length + '</td>' +
            '<td>' + r.words + '</td>' +
            '<td><strong>' + r.score + ' pts</strong></td>' +
          '</tr>';
        }).join("") +
        '</tbody></table>';
  }

  function renderCwNotebook() {
    const prog = getMyProgress();
    const vocab = window.CrosswordEngine.getAllVocabularyFromSolved(prog.solved_puzzles || [], prog.puzzle_states || {});
    const search = (el("cw-notebook-search").value || "").trim().toLowerCase();
    const lvlFilter = el("cw-notebook-level-filter").value;

    const filtered = vocab.filter(function (v) {
      if (lvlFilter !== "all" && String(v.level) !== lvlFilter) return false;
      if (search) {
        const hay = (v.display + " " + v.fr + " " + v.en + " " + v.clue).toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });

    el("cw-notebook-stats").innerHTML =
      '<span class="meta-chip">📘 ' + vocab.length + ' ' + escapeHtml(window.I18N.t("cw.colWords")) + '</span>' +
      '<span class="meta-chip">🧩 ' + (prog.solved_puzzles || []).length + ' ' + escapeHtml(window.I18N.t("cw.colGrids")) + '</span>';

    if (filtered.length === 0) {
      el("cw-notebook-list").innerHTML = '<p class="muted-text">Resolva palavras nas grelhas para preencher o seu caderno de vocabulário PT-PT!</p>';
      return;
    }

    el("cw-notebook-list").innerHTML = filtered.map(function (v) {
      return '<div class="vocab-card">' +
        '<div class="vocab-card-top">' +
          '<span class="vocab-word">' + escapeHtml(v.display) + '</span>' +
          '<button type="button" class="btn btn-outline btn-sm" data-speak-word="' + escapeHtml(v.display) + '">🔊</button>' +
        '</div>' +
        '<div class="muted-text" style="margin-bottom:4px"><strong>' + escapeHtml(v.pos) + '</strong> · Nível ' + v.level + '</div>' +
        '<div style="font-size:0.86rem">🇫🇷 ' + escapeHtml(v.fr) + '<br/>🇬🇧 ' + escapeHtml(v.en) + '</div>' +
        '<div class="vocab-example">"' + escapeHtml(v.ex) + '"</div>' +
      '</div>';
    }).join("");
  }

  // ==================== ADMIN TAB ====================
  async function renderAdmin() {
    if (!state.user || state.user.role !== "admin") return;
    const nowMa = window.ShiftEngine.getMoroccoNowParts();
    const dateInput = el("admin-absence-date");
    if (!dateInput.value) dateInput.value = nowMa.dateStr;

    renderAdminAbsenceCheckboxes(dateInput.value);
    renderAdminAbsencePreview(dateInput.value);
    renderAdminAbsencesLog();

    // Friday dropdown (upcoming + next 4 Fridays)
    const friSel = el("admin-friday-select");
    const firstFri = window.ShiftEngine.getUpcomingFriday(nowMa.dateStr);
    const currentFriVal = friSel.value || firstFri;
    friSel.innerHTML = [0, 7, 14, 21, 28].map(function (offset) {
      const f = window.ShiftEngine.addDays(firstFri, offset);
      const hol = window.ShiftEngine.getHolidayName(f);
      return '<option value="' + f + '">' + escapeHtml(formatDisplayDate(f)) + (hol ? ' 🎌 ' + escapeHtml(hol) : '') + '</option>';
    }).join("");
    friSel.value = currentFriVal;

    const jouSel = el("admin-joumoaa-override");
    const defaultJ = window.ShiftEngine.getDefaultJoumoaaAgent(friSel.value);
    const existingDraw = state.drawsMap[friSel.value];
    jouSel.innerHTML = (window.APP_CONFIG.AGENTS || []).map(function (a) {
      return '<option value="' + a.id + '">' + escapeHtml(a.name) + (a.id === defaultJ ? " (Rotação)" : "") + '</option>';
    }).join("");
    jouSel.value = existingDraw ? existingDraw.joumoaaAgent : defaultJ;

    renderAdminFridayPreview(friSel.value);
    renderAdminHolidays();
    await renderAdminAgents();
  }

  // ---- Admin: jours fériés ----
  function renderAdminHolidays() {
    const yearSel = el("admin-holiday-year");
    if (!yearSel) return;
    const curYear = Number(window.ShiftEngine.getMoroccoNowParts().dateStr.slice(0, 4));
    if (!state.holidayYear) state.holidayYear = curYear;
    yearSel.innerHTML = [curYear - 1, curYear, curYear + 1, curYear + 2].map(function (y) {
      return '<option value="' + y + '">' + y + '</option>';
    }).join("");
    yearSel.value = String(state.holidayYear);

    const rows = window.ShiftEngine.listHolidaysForYear(state.holidayYear);
    const t = window.I18N.t;
    el("admin-holidays-list").innerHTML = '<div class="friday-info-list">' + rows.map(function (h) {
      const isFri = window.ShiftEngine.getDayOfWeek(h.date) === 5;
      const dow = window.I18N.t("days.short")[window.ShiftEngine.getDayOfWeek(h.date)];
      const tag = !h.active ? t("admin.holidayDisabled") : (h.source === "auto" ? t("admin.holidayAuto") : t("admin.holidayManual"));
      let btn;
      if (!h.active) {
        btn = '<button type="button" class="btn btn-ghost btn-sm" data-hol-action="restore" data-hol-date="' + h.date + '">' + escapeHtml(t("admin.holidayRestore")) + '</button>';
      } else if (h.source === "auto") {
        btn = '<button type="button" class="btn btn-ghost btn-sm" data-hol-action="disable" data-hol-date="' + h.date + '">' + escapeHtml(t("admin.holidayDisable")) + '</button>';
      } else {
        btn = '<button type="button" class="btn btn-ghost btn-sm" data-hol-action="delete" data-hol-date="' + h.date + '">' + escapeHtml(t("admin.holidayDelete")) + '</button>';
      }
      return '<div class="friday-slot-row' + (isFri && h.active ? ' first' : '') + '" style="' + (!h.active ? 'opacity:.55;text-decoration:line-through' : '') + '">' +
        '<span><strong>' + escapeHtml(dow + " " + formatDisplayDate(h.date)) + '</strong> · ' + escapeHtml(h.name) +
          ' <span class="muted-text">(' + escapeHtml(tag) + ')</span>' +
          (isFri && h.active ? ' <span class="muted-text">🕌 ' + escapeHtml(t("admin.holidayFridayNote")) + '</span>' : '') +
        '</span>' + btn +
      '</div>';
    }).join("") + '</div>';
  }

  async function refreshAfterHolidayChange() {
    state.drawsMap = await window.DataService.getDrawsMap();
    const nowMa = window.ShiftEngine.getMoroccoNowParts();
    await window.DataService.ensureFridayDraw(window.ShiftEngine.getUpcomingFriday(nowMa.dateStr), state.absencesMap, state.drawsMap);
    toast(window.I18N.t("admin.savedOk"), "success");
    renderAdmin();
    renderToday();
    renderCalendar();
  }

  // ==================== PRIVATE MESSAGING (WHATSAPP & MESSENGER) ====================
  function renderMessagingIntegrations() {
    if (!window.MessagingService || !state.user) return;
    document.querySelectorAll("[data-chat-view]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-chat-view") === state.chatView);
    });
    el("chat-view-team").classList.toggle("hidden", state.chatView !== "team");
    el("chat-view-integrations").classList.toggle("hidden", state.chatView !== "integrations");

    el("msg-owner-badge").textContent = state.user.name;
    const st = window.MessagingService.getState();

    // WhatsApp status
    const wa = st.whatsapp || {};
    el("wa-status-pill").textContent = wa.connected ? ("Ligado (" + wa.phone + ")") : "Desligado";
    el("wa-status-pill").className = "status-pill " + (wa.connected ? "ok" : "");
    el("wa-disconnect-btn").classList.toggle("hidden", !wa.connected);
    el("wa-sync-btn").classList.toggle("hidden", !wa.connected);
    if (wa.phone && !el("wa-phone").value) el("wa-phone").value = wa.phone;
    if (wa.displayName && !el("wa-name").value) el("wa-name").value = wa.displayName;
    if (wa.webhookUrl && !el("wa-webhook").value) el("wa-webhook").value = wa.webhookUrl;

    // Messenger status
    const fb = st.messenger || {};
    el("fb-status-pill").textContent = fb.connected ? ("Ligado (" + fb.accountName + ")") : "Desligado";
    el("fb-status-pill").className = "status-pill " + (fb.connected ? "ok" : "");
    el("fb-disconnect-btn").classList.toggle("hidden", !fb.connected);
    el("fb-sync-btn").classList.toggle("hidden", !fb.connected);
    if (fb.accountName && !el("fb-account").value) el("fb-account").value = fb.accountName;
    if (fb.pageId && !el("fb-page-id").value) el("fb-page-id").value = fb.pageId;
    if (fb.webhookUrl && !el("fb-webhook").value) el("fb-webhook").value = fb.webhookUrl;

    // Private Inbox
    const filter = el("msg-inbox-filter").value || "all";
    const items = (st.inbox || []).filter(function (m) {
      return filter === "all" || m.channel === filter;
    });
    const box = el("msg-private-inbox");
    if (items.length === 0) {
      box.innerHTML = '<p class="muted-text" style="padding:12px 0">Nenhuma mensagem recebida ainda. Ligue o WhatsApp ou Messenger acima e clique em "Receber / Sincronizar" ou importe um ficheiro.</p>';
      return;
    }

    box.innerHTML = items.map(function (m) {
      const badge = m.channel === "whatsapp"
        ? '<span class="msg-brand-badge wa">WhatsApp</span>'
        : '<span class="msg-brand-badge fb">Messenger</span>';
      let mediaHtml = "";
      if (m.msgType === "audio" && m.audioUrl) {
        mediaHtml = '<div class="msg-audio-box"><audio controls src="' + escapeHtml(m.audioUrl) + '"></audio></div>';
      } else if (m.fileUrl) {
        const isImg = (m.fileType || "").startsWith("image/");
        const isAud = (m.fileType || "").startsWith("audio/");
        if (isImg) {
          mediaHtml = '<div class="msg-file-box"><img src="' + escapeHtml(m.fileUrl) + '" alt="' + escapeHtml(m.fileName) + '" class="msg-img-preview" /><a href="' + escapeHtml(m.fileUrl) + '" download="' + escapeHtml(m.fileName || "ficheiro") + '" class="btn btn-outline btn-sm">⬇ ' + escapeHtml(m.fileName || "Descarregar") + '</a></div>';
        } else if (isAud) {
          mediaHtml = '<div class="msg-audio-box"><audio controls src="' + escapeHtml(m.fileUrl) + '"></audio></div>';
        } else {
          mediaHtml = '<div class="msg-file-box"><a href="' + escapeHtml(m.fileUrl) + '" download="' + escapeHtml(m.fileName || "ficheiro") + '" class="btn btn-outline btn-sm">📄 ' + escapeHtml(m.fileName || "Ficheiro recebido") + '</a></div>';
        }
      }
      const time = m.receivedAt ? new Date(m.receivedAt).toLocaleString("pt-PT") : "";
      return '<div class="msg-inbox-item">' +
        '<div class="msg-inbox-head">' +
          '<div>' + badge + ' <strong>' + escapeHtml(m.senderName) + '</strong> <span class="muted-text">' + escapeHtml(m.senderHandle) + '</span></div>' +
          '<span class="muted-text">' + escapeHtml(time) + '</span>' +
        '</div>' +
        (m.text ? '<p class="msg-inbox-text">' + escapeHtml(m.text) + '</p>' : "") +
        mediaHtml +
      '</div>';
    }).join("");
  }

  // ==================== LUSOPHONE JOB OFFERS TAB ====================
  function renderJobs(isManualRefresh) {
    if (!window.JobsService) return;
    const res = window.JobsService.fetchFilteredOffers(Boolean(isManualRefresh));
    state.jobsData = res;

    const alertBox = el("jobs-new-alert");
    const badge = el("jobs-alert-badge");
    if (res.newOffers.length > 0) {
      badge.textContent = String(res.newOffers.length);
      badge.classList.remove("hidden");
      alertBox.classList.remove("hidden");
      alertBox.innerHTML = '🔔 <strong>' + res.newOffers.length + ' nova(s) oferta(s) lusófona(s) encontrada(s)!</strong> ' +
        res.newOffers.map(function (o) { return escapeHtml(o.title); }).join(" · ");
      if (isManualRefresh) {
        toast("🔔 " + res.newOffers.length + " nova(s) oferta(s) em Português!", "success");
      }
      window.DataService.markJobsSeen(res.newOffers.map(function (o) { return o.id; }));
    } else {
      badge.classList.add("hidden");
      if (isManualRefresh) {
        alertBox.classList.add("hidden");
        toast("Nenhuma nova oferta lusófona nesta atualização.", "info");
      }
    }

    const q = (el("jobs-search-input").value || "").trim().toLowerCase();
    const sector = el("jobs-sector-filter").value || "all";
    const visible = res.offers.filter(function (o) {
      if (sector !== "all" && o.sector !== sector) return false;
      if (q) {
        const hay = (o.title + " " + o.company + " " + o.location + " " + o.description).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    el("jobs-filter-stats").textContent = visible.length + " ofertas PT · " + res.rejectedCount + " falsos positivos filtrados";

    const listEl = el("jobs-list");
    if (visible.length === 0) {
      listEl.innerHTML = '<p class="muted-text">Nenhuma oferta lusófona corresponde aos filtros atuais.</p>';
      return;
    }

    const newSet = new Set(res.newOffers.map(function (o) { return o.id; }));
    listEl.innerHTML = visible.map(function (o) {
      const isNew = newSet.has(o.id);
      return '<article class="job-card ' + (isNew ? "is-new" : "") + '">' +
        '<div class="job-card-head">' +
          '<div>' +
            (isNew ? '<span class="job-new-tag">NOVO</span> ' : "") +
            '<h3>' + escapeHtml(o.title) + '</h3>' +
            '<p class="muted-text">' + escapeHtml(o.company) + ' · 📍 ' + escapeHtml(o.location) + '</p>' +
          '</div>' +
          '<span class="status-pill ok">🇵🇹 Português</span>' +
        '</div>' +
        '<p class="job-desc">' + escapeHtml(o.description) + '</p>' +
        '<div class="job-meta-row">' +
          '<span class="job-chip">💼 ' + escapeHtml(o.contract) + '</span>' +
          '<span class="job-chip">💰 ' + escapeHtml(o.salary) + '</span>' +
          o.languages.map(function (l) { return '<span class="job-chip lang">' + escapeHtml(l) + '</span>'; }).join("") +
        '</div>' +
        '<div class="job-card-foot">' +
          '<span class="muted-text">📅 ' + escapeHtml(o.publishedAt) + '</span>' +
          '<a href="' + escapeHtml(o.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Ver oferta ↗</a>' +
        '</div>' +
      '</article>';
    }).join("");
  }

  // ==================== ADMIN: AGENT ACCOUNTS MANAGEMENT ====================
  async function renderAdminAgents() {
    const listEl = el("admin-agents-list");
    if (!listEl) return;
    const agents = await window.DataService.getAgents(true);
    listEl.innerHTML = agents.map(function (a) {
      const isMe = state.user && state.user.id === a.id;
      return '<div class="admin-agent-row ' + (a.active === false ? "inactive" : "") + '">' +
        '<div class="admin-agent-info">' +
          '<span class="avatar-circle" style="background:' + escapeHtml(a.color || "#046A38") + '">' + escapeHtml(a.initials) + '</span>' +
          '<div>' +
            '<strong>' + escapeHtml(a.name) + '</strong> ' +
            '<span class="status-pill ' + (a.role === "admin" ? "ok" : "") + '">' + escapeHtml(a.role) + '</span>' +
            (a.active === false ? ' <span class="status-pill">Desativado</span>' : "") +
            '<div class="muted-text" style="font-size:0.8rem">ID: ' + escapeHtml(a.id) + ' · ' + escapeHtml(a.email || "") + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="admin-btn-row">' +
          '<button type="button" class="btn btn-outline btn-sm" data-edit-agent="' + escapeHtml(a.id) + '">✏️ Editar / Senha</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-toggle-agent="' + escapeHtml(a.id) + '" ' + (isMe ? "disabled" : "") + '>' + (a.active === false ? "Ativar" : "Desativar") + '</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-delete-agent="' + escapeHtml(a.id) + '" ' + (isMe ? "disabled" : "") + '>🗑️</button>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  function renderAdminAbsenceCheckboxes(dateStr) {
    const absSet = new Set(state.absencesMap[dateStr] || []);
    el("admin-absence-checkboxes").innerHTML = (window.APP_CONFIG.AGENTS || []).map(function (a) {
      return '<label class="absence-check-pill">' +
        '<input type="checkbox" name="admin-absent-agent" value="' + a.id + '" ' + (absSet.has(a.id) ? "checked" : "") + ' />' +
        '<span class="avatar-circle" style="background:' + a.color + '">' + escapeHtml(a.initials) + '</span>' +
        '<span>' + escapeHtml(a.name) + '</span>' +
      '</label>';
    }).join("");
  }

  function renderAdminAbsencePreview(dateStr) {
    const checked = Array.from(document.querySelectorAll('input[name="admin-absent-agent"]:checked')).map(function (c) { return c.value; });
    const tempAbs = Object.assign({}, state.absencesMap);
    tempAbs[dateStr] = checked;

    const sched = window.ShiftEngine.getScheduleForDate(dateStr, tempAbs, state.drawsMap);
    const box = el("admin-absence-preview");
    if (sched.type === "weekend") {
      box.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("today.weekendMsg")) + '</p>';
      return;
    }
    if (sched.type === "holiday") {
      box.innerHTML = holidayBlockHtml(sched);
      return;
    }
    box.innerHTML = '<div class="friday-info-list">' +
      sched.assignments.map(function (a) {
        return '<div class="friday-slot-row"><span>' + a.slotNumber + 'º · ' + escapeHtml(a.slotInfo.lunch) + '</span>' +
          '<strong>' + escapeHtml(a.agent.name) + (a.shiftedUp ? ' (↑ ' + a.baseSlotNumber + 'º → ' + a.slotNumber + 'º)' : '') + '</strong></div>';
      }).join("") +
      sched.absentAgents.map(function (ab) {
        return '<div class="friday-slot-row" style="background:var(--pt-red-soft)"><span>' + escapeHtml(window.I18N.t("today.absentTag")) + '</span><strong>' + escapeHtml(ab.agent.name) + '</strong></div>';
      }).join("") +
    '</div>';
  }

  function renderAdminFridayPreview(fridayStr) {
    const sched = window.ShiftEngine.getScheduleForDate(fridayStr, state.absencesMap, state.drawsMap);
    const box = el("admin-friday-preview");
    const isHol = sched.type === "holiday";
    el("admin-run-draw-btn").disabled = isHol;
    el("admin-redraw-btn").disabled = isHol;
    if (isHol) {
      box.innerHTML = holidayBlockHtml(sched) +
        '<p class="muted-text" style="margin-top:6px">' + escapeHtml(window.I18N.t("admin.holidayFridayBlocked")) + '</p>';
    } else if (sched.drawPending) {
      const avoided = sched.avoidedLastSlotAgent ? getAgent(sched.avoidedLastSlotAgent).name : "—";
      box.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("friday.pendingInfo")) + '</p>' +
        '<p style="margin:6px 0 0;font-size:0.85rem">1º Al Joumoaa: <strong>' + escapeHtml(getAgent(sched.joumoaaAgentId).name) + '</strong> · 🛡️ ' + escapeHtml(avoided) + '</p>';
    } else {
      box.innerHTML = '<div class="friday-info-list">' +
        sched.assignments.map(function (a) {
          return '<div class="friday-slot-row ' + (a.isJoumoaa ? "first" : "") + '">' +
            '<span>' + a.slotNumber + 'º · ' + escapeHtml(a.slotInfo.lunch) + '</span>' +
            '<strong>' + (a.isJoumoaa ? "🕌 " : "") + escapeHtml(a.agent.name) + '</strong>' +
          '</div>';
        }).join("") +
      '</div>';
    }
  }

  function renderAdminAbsencesLog() {
    const keys = Object.keys(state.absencesMap).sort();
    const box = el("admin-absences-list");
    if (keys.length === 0) {
      box.innerHTML = '<p class="muted-text">' + escapeHtml(window.I18N.t("admin.noAbsences")) + '</p>';
      return;
    }
    box.innerHTML = '<div class="friday-info-list">' + keys.map(function (d) {
      const names = (state.absencesMap[d] || []).map(function (id) { return getAgent(id).name; }).join(", ");
      return '<div class="friday-slot-row"><span><strong>' + escapeHtml(formatDisplayDate(d)) + '</strong></span><span>' + escapeHtml(names) + '</span></div>';
    }).join("") + '</div>';
  }

  // ==================== GLOBAL EVENTS ====================
  function bindGlobalEvents() {
    // Language switcher
    document.addEventListener("click", function (e) {
      const langBtn = e.target.closest(".lang-btn");
      if (langBtn) {
        window.I18N.setLang(langBtn.getAttribute("data-lang"));
        if (state.user) {
          populateStaticSelects();
          switchTab(state.activeTab);
        } else {
          showAuthScreen();
        }
        return;
      }

      // Demo quick login
      const demoBtn = e.target.closest("[data-demo-agent]");
      if (demoBtn) {
        const user = window.DataService.signInDemo(demoBtn.getAttribute("data-demo-agent"));
        if (user) onAuthenticated(user);
        return;
      }

      // Nav tabs
      const navTab = e.target.closest(".nav-tab");
      if (navTab) {
        switchTab(navTab.getAttribute("data-tab"));
        return;
      }

      // Calendar month day click
      const calCell = e.target.closest("[data-cal-date]");
      if (calCell) {
        state.selectedDayDetail = calCell.getAttribute("data-cal-date");
        renderDayDetailCard();
        return;
      }
      if (e.target.id === "close-day-detail") {
        state.selectedDayDetail = null;
        renderDayDetailCard();
        return;
      }

      // Chat reactions / reply / remove pending file
      const reactBtn = e.target.closest("[data-react-msg]");
      if (reactBtn) {
        window.DataService.toggleReaction(reactBtn.getAttribute("data-react-msg"), reactBtn.getAttribute("data-react-emoji"))
          .then(function () { return window.DataService.getMessages(); })
          .then(function (msgs) { state.messages = msgs; renderChat(); });
        return;
      }
      const replyBtn = e.target.closest("[data-reply-msg]");
      if (replyBtn) {
        const msg = state.messages.find(function (m) { return m.id === replyBtn.getAttribute("data-reply-msg"); });
        if (msg) {
          const sender = getAgent(msg.sender_id).name;
          state.replyTo = { id: msg.id, preview: sender + ": " + (msg.body || "📎").slice(0, 55) };
          el("chat-reply-preview").textContent = "↩ " + state.replyTo.preview;
          el("chat-reply-bar").classList.remove("hidden");
          el("chat-input").focus();
        }
        return;
      }
      const rmFile = e.target.closest("[data-remove-file]");
      if (rmFile) {
        state.pendingFiles.splice(Number(rmFile.getAttribute("data-remove-file")), 1);
        renderPendingFiles();
        return;
      }

      // Crosswords sub-tabs, level selection, puzzle selection, clue click
      const cwViewBtn = e.target.closest("[data-cw-view]");
      if (cwViewBtn) {
        state.cwView = cwViewBtn.getAttribute("data-cw-view");
        renderCrosswords();
        return;
      }
      const cwLvlBtn = e.target.closest("[data-cw-level]");
      if (cwLvlBtn && !cwLvlBtn.disabled) {
        state.cwLevel = Number(cwLvlBtn.getAttribute("data-cw-level"));
        const firstP = window.CrosswordEngine.getPuzzlesByLevel(state.cwLevel)[0];
        if (firstP) state.cwPuzzleId = firstP.id;
        state.cwActiveWordIdx = 0;
        state.cwFocusedCell = null;
        state.cwWrongCells = {};
        renderCwPlay();
        return;
      }
      const cwPuzBtn = e.target.closest("[data-cw-puzzle]");
      if (cwPuzBtn) {
        state.cwPuzzleId = cwPuzBtn.getAttribute("data-cw-puzzle");
        state.cwActiveWordIdx = 0;
        state.cwFocusedCell = null;
        state.cwWrongCells = {};
        renderCwPlay();
        return;
      }
      const selectWordEl = e.target.closest("[data-select-word]");
      if (selectWordEl) {
        const idx = Number(selectWordEl.getAttribute("data-select-word"));
        state.cwActiveWordIdx = idx;
        const puz = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
        const w = puz.words[idx];
        if (w) state.cwFocusedCell = { r: w.row, c: w.col };
        renderCwPlay();
        return;
      }
      if (e.target.id === "cw-speak-active") {
        const puz = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
        const w = puz.words[state.cwActiveWordIdx];
        if (w) window.CrosswordEngine.speakPortuguese(w.display + ". " + w.ex);
        return;
      }
      const speakWordBtn = e.target.closest("[data-speak-word]");
      if (speakWordBtn) {
        window.CrosswordEngine.speakPortuguese(speakWordBtn.getAttribute("data-speak-word"));
        return;
      }
    });

    // Login Submit (Supabase Live OR Local Credentials)
    el("login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      el("login-error").classList.add("hidden");
      requestNotifPermission();
      const submitBtn = el("login-form").querySelector('button[type="submit"]');
      const btnLabel = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = "…";
      try {
        const email = el("login-email").value.trim();
        const pass = el("login-password").value;
        const user = window.DataService.isLiveMode()
          ? await window.DataService.signInLive(email, pass)
          : window.DataService.signInLocal(email, pass);
        await onAuthenticated(user);
      } catch (err) {
        const live = window.DataService.isLiveMode();
        const detail = (err && err.message) ? err.message : "";
        let msg = window.I18N.t("auth.invalidCreds");
        if (live && detail === "Unauthorized account") {
          msg = "Compte Auth trouvé mais profil manquant dans public.profiles (exécutez fix-login.sql).";
        } else if (live && detail) {
          msg = msg + " (" + detail + ")";
        }
        console.error("Login error:", err);
        el("login-error").textContent = msg;
        el("login-error").classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = btnLabel;
      }
    });

    function openAppWindow(name, url) {
      const w = Math.min(1180, window.screen.availWidth - 80);
      const hgt = Math.min(840, window.screen.availHeight - 80);
      const left = Math.max(0, Math.round((window.screen.availWidth - w) / 2));
      const top = Math.max(0, Math.round((window.screen.availHeight - hgt) / 2));
      const win = window.open(url, name, "popup=yes,width=" + w + ",height=" + hgt + ",left=" + left + ",top=" + top + ",resizable=yes,scrollbars=yes");
      if (!win) {
        toast(window.I18N.t("wa.popupBlocked"), "error");
        return;
      }
      win.focus();
    }
    document.addEventListener("click", function (e) {
      const appBtn = e.target.closest("[data-open-app]");
      if (appBtn) {
        const which = appBtn.getAttribute("data-open-app");
        openAppWindow(which === "whatsapp" ? "srp_whatsapp" : "srp_messenger",
          which === "whatsapp" ? "https://web.whatsapp.com/" : "https://www.messenger.com/");
        return;
      }
      if (e.target.closest("#wa-quick-send")) {
        const digits = (el("wa-quick-phone").value || "").replace(/[^\d]/g, "");
        if (digits.length < 8) { toast(window.I18N.t("wa.badPhone"), "error"); return; }
        const text = (el("wa-quick-text").value || "").trim();
        openAppWindow("srp_whatsapp", "https://web.whatsapp.com/send?phone=" + digits + (text ? "&text=" + encodeURIComponent(text) : ""));
      }
    });

    const pwdDialog = el("pwd-dialog");
    function showPwdError(key) {
      const box = el("pwd-error");
      box.textContent = window.I18N.t(key);
      box.classList.remove("hidden");
    }
    el("pwd-btn").addEventListener("click", function () {
      el("pwd-form").reset();
      el("pwd-error").classList.add("hidden");
      if (pwdDialog.showModal) pwdDialog.showModal(); else pwdDialog.setAttribute("open", "");
      el("pwd-current").focus();
    });
    el("pwd-cancel").addEventListener("click", function () {
      if (pwdDialog.close) pwdDialog.close(); else pwdDialog.removeAttribute("open");
    });
    el("pwd-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      el("pwd-error").classList.add("hidden");
      const cur = el("pwd-current").value;
      const nw = el("pwd-new").value;
      const cf = el("pwd-confirm").value;
      if (nw.length < 8) { showPwdError("pwd.errShort"); return; }
      if (nw !== cf) { showPwdError("pwd.errMatch"); return; }
      if (nw === cur) { showPwdError("pwd.errSame"); return; }
      const saveBtn = el("pwd-save");
      saveBtn.disabled = true;
      try {
        await window.DataService.changePassword(cur, nw);
        if (pwdDialog.close) pwdDialog.close();
        toast(window.I18N.t("pwd.ok"), "success");
      } catch (err) {
        const map = { DEMO: "pwd.errDemo", CURRENT: "pwd.errCurrent", SAME: "pwd.errSame", SHORT: "pwd.errShort" };
        showPwdError(map[err.message] || "pwd.errGeneric");
      } finally {
        saveBtn.disabled = false;
      }
    });

    const notifBtn = el("notif-enable-btn");
    if (notifBtn) {
      notifBtn.addEventListener("click", function () {
        requestNotifPermission().then(function (perm) {
          updateNotifButton();
          if (perm === "granted") toast(window.I18N.t("chat.notifEnabledToast"), "success");
        });
      });
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && state.user && state.activeTab === "chat" && state.chatView === "team") {
        state.unreadChatCount = 0;
        updateUnreadBadge();
      }
    });

    el("logout-btn").addEventListener("click", async function () {
      await window.DataService.signOut();
      state.user = null;
      showAuthScreen();
    });

    el("goto-crosswords-btn").addEventListener("click", function () {
      switchTab("crosswords");
    });

    // Calendar Controls
    el("cal-view-week").addEventListener("click", function () {
      state.calView = "week";
      el("cal-view-week").classList.add("active");
      el("cal-view-month").classList.remove("active");
      renderCalendar();
    });
    el("cal-view-month").addEventListener("click", function () {
      state.calView = "month";
      el("cal-view-month").classList.add("active");
      el("cal-view-week").classList.remove("active");
      renderCalendar();
    });
    el("cal-prev-btn").addEventListener("click", function () {
      if (state.calView === "week") {
        state.calCursorDate = window.ShiftEngine.addDays(state.calCursorDate, -7);
      } else {
        const d = window.ShiftEngine.parseDateUTC(state.calCursorDate);
        d.setUTCMonth(d.getUTCMonth() - 1);
        state.calCursorDate = window.ShiftEngine.formatDateUTC(d);
      }
      renderCalendar();
    });
    el("cal-next-btn").addEventListener("click", function () {
      if (state.calView === "week") {
        state.calCursorDate = window.ShiftEngine.addDays(state.calCursorDate, 7);
      } else {
        const d = window.ShiftEngine.parseDateUTC(state.calCursorDate);
        d.setUTCMonth(d.getUTCMonth() + 1);
        state.calCursorDate = window.ShiftEngine.formatDateUTC(d);
      }
      renderCalendar();
    });
    el("cal-today-btn").addEventListener("click", function () {
      state.calCursorDate = window.ShiftEngine.getMoroccoNowParts().dateStr;
      renderCalendar();
    });
    el("cal-agent-filter").addEventListener("change", function (e) {
      state.calAgentFilter = e.target.value;
      renderCalendar();
    });

    // Chat Events
    el("chat-attach-btn").addEventListener("click", function () {
      el("chat-file-input").click();
    });
    el("chat-file-input").addEventListener("change", function (e) {
      const maxBytes = (window.APP_CONFIG.MAX_CHAT_FILE_MB || 20) * 1024 * 1024;
      Array.from(e.target.files || []).forEach(function (f) {
        if (f.size > maxBytes) {
          toast(window.I18N.t("chat.fileTooBig", { mb: window.APP_CONFIG.MAX_CHAT_FILE_MB || 20 }), "error");
        } else {
          state.pendingFiles.push(f);
        }
      });
      e.target.value = "";
      renderPendingFiles();
    });
    el("chat-cancel-reply").addEventListener("click", function () {
      state.replyTo = null;
      el("chat-reply-bar").classList.add("hidden");
    });
    el("chat-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const text = el("chat-input").value.trim();
      if (!text && state.pendingFiles.length === 0) return;

      const files = state.pendingFiles.slice();
      const reply = state.replyTo;
      el("chat-input").value = "";
      state.pendingFiles = [];
      state.replyTo = null;
      el("chat-reply-bar").classList.add("hidden");
      renderPendingFiles();

      try {
        const saved = await window.DataService.sendMessage(text, files, reply);
        if (!window.DataService.isLiveMode()) {
          state.messages.push(saved);
          renderChat();
        }
      } catch (err) {
        toast(err.message || "Error sending message", "error");
      }
    });

    // Crossword grid typing & navigation
    const cwGrid = el("cw-grid");
    cwGrid.addEventListener("focusin", function (e) {
      const inp = e.target;
      if (!inp.matches("input[data-cw-r]")) return;
      const r = Number(inp.getAttribute("data-cw-r"));
      const c = Number(inp.getAttribute("data-cw-c"));
      state.cwFocusedCell = { r: r, c: c };

      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      const cellModel = window.CrosswordEngine.buildCellModel(puzzle)[r][c];
      const belongsToCurrent = cellModel.words.some(function (w) { return w.wordIndex === state.cwActiveWordIdx; });
      if (!belongsToCurrent && cellModel.words.length > 0) {
        state.cwActiveWordIdx = cellModel.words[0].wordIndex;
        renderCwPlay();
      }
    });

    cwGrid.addEventListener("click", function (e) {
      const inp = e.target;
      if (!inp.matches("input[data-cw-r]")) return;
      const r = Number(inp.getAttribute("data-cw-r"));
      const c = Number(inp.getAttribute("data-cw-c"));
      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      const cellModel = window.CrosswordEngine.buildCellModel(puzzle)[r][c];
      if (state.cwFocusedCell && state.cwFocusedCell.r === r && state.cwFocusedCell.c === c && cellModel.words.length > 1) {
        const curPos = cellModel.words.findIndex(function (w) { return w.wordIndex === state.cwActiveWordIdx; });
        state.cwActiveWordIdx = cellModel.words[(curPos + 1) % cellModel.words.length].wordIndex;
        renderCwPlay();
      }
    });

    cwGrid.addEventListener("input", async function (e) {
      const inp = e.target;
      if (!inp.matches("input[data-cw-r]")) return;
      const r = Number(inp.getAttribute("data-cw-r"));
      const c = Number(inp.getAttribute("data-cw-c"));
      const ch = window.CrosswordEngine.normalizeChar(inp.value);
      inp.value = ch;

      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      const prog = getMyProgress();
      const pState = (prog.puzzle_states && prog.puzzle_states[puzzle.id]) || { inputs: {}, hints: 0, solved: false };
      const inputs = Object.assign({}, pState.inputs || {});
      const key = r + "," + c;
      if (ch) inputs[key] = ch; else delete inputs[key];
      delete state.cwWrongCells[key];

      if (ch) {
        const activeW = puzzle.words[state.cwActiveWordIdx];
        if (activeW) {
          const dr = activeW.dir === "down" ? 1 : 0;
          const dc = activeW.dir === "across" ? 1 : 0;
          const nextR = r + dr;
          const nextC = c + dc;
          const endR = activeW.row + (activeW.answer.length - 1) * dr;
          const endC = activeW.col + (activeW.answer.length - 1) * dc;
          if (nextR <= endR && nextC <= endC) {
            state.cwFocusedCell = { r: nextR, c: nextC };
          }
        }
      }

      await persistCrosswordState(puzzle.id, inputs, 0);
      renderCwPlay();
    });

    cwGrid.addEventListener("keydown", async function (e) {
      const inp = e.target;
      if (!inp.matches("input[data-cw-r]")) return;
      const r = Number(inp.getAttribute("data-cw-r"));
      const c = Number(inp.getAttribute("data-cw-c"));
      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);

      if (e.key === "Backspace" && !inp.value) {
        const activeW = puzzle.words[state.cwActiveWordIdx];
        if (activeW) {
          const dr = activeW.dir === "down" ? 1 : 0;
          const dc = activeW.dir === "across" ? 1 : 0;
          const prevR = r - dr;
          const prevC = c - dc;
          if (prevR >= activeW.row && prevC >= activeW.col) {
            e.preventDefault();
            state.cwFocusedCell = { r: prevR, c: prevC };
            renderCwPlay();
          }
        }
      }
    });

    el("cw-hint-btn").addEventListener("click", async function () {
      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      const prog = getMyProgress();
      const pState = (prog.puzzle_states && prog.puzzle_states[puzzle.id]) || { inputs: {}, hints: 0, solved: false };
      const inputs = Object.assign({}, pState.inputs || {});
      const w = puzzle.words[state.cwActiveWordIdx] || puzzle.words[0];
      if (!w) return;

      const dr = w.dir === "down" ? 1 : 0;
      const dc = w.dir === "across" ? 1 : 0;
      for (let i = 0; i < w.answer.length; i++) {
        const rr = w.row + i * dr;
        const cc = w.col + i * dc;
        const key = rr + "," + cc;
        if ((inputs[key] || "") !== w.answer[i]) {
          inputs[key] = w.answer[i];
          delete state.cwWrongCells[key];
          state.cwFocusedCell = { r: rr, c: cc };
          await persistCrosswordState(puzzle.id, inputs, 1);
          renderCwPlay();
          return;
        }
      }
    });

    el("cw-check-btn").addEventListener("click", function () {
      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      const prog = getMyProgress();
      const inputs = ((prog.puzzle_states && prog.puzzle_states[puzzle.id]) || {}).inputs || {};
      const grid = window.CrosswordEngine.buildCellModel(puzzle);
      let ok = 0;
      let total = 0;
      state.cwWrongCells = {};

      for (let r = 0; r < puzzle.rows; r++) {
        for (let c = 0; c < puzzle.cols; c++) {
          const cell = grid[r][c];
          if (cell.type !== "letter") continue;
          total++;
          const key = r + "," + c;
          if ((inputs[key] || "") === cell.letter) {
            ok++;
          } else if (inputs[key]) {
            state.cwWrongCells[key] = true;
          }
        }
      }
      renderCwPlay();
      if (ok === total) {
        toast(window.I18N.t("cw.congrats"), "success");
      } else {
        toast(window.I18N.t("cw.checkPartial", { ok: ok, total: total }));
      }
    });

    el("cw-reset-btn").addEventListener("click", async function () {
      const puzzle = window.CrosswordEngine.getPuzzleById(state.cwPuzzleId);
      state.cwWrongCells = {};
      await persistCrosswordState(puzzle.id, {}, 0);
      renderCwPlay();
    });

    el("cw-notebook-search").addEventListener("input", renderCwNotebook);
    el("cw-notebook-level-filter").addEventListener("change", renderCwNotebook);

    // Admin Controls
    el("admin-absence-date").addEventListener("change", function (e) {
      renderAdminAbsenceCheckboxes(e.target.value);
      renderAdminAbsencePreview(e.target.value);
    });
    el("admin-absence-checkboxes").addEventListener("change", function () {
      renderAdminAbsencePreview(el("admin-absence-date").value);
    });
    el("admin-save-absence-btn").addEventListener("click", async function () {
      const d = el("admin-absence-date").value;
      if (!d) return;
      const checked = Array.from(document.querySelectorAll('input[name="admin-absent-agent"]:checked')).map(function (c) { return c.value; });
      state.absencesMap = await window.DataService.saveAbsencesForDate(d, checked);
      toast(window.I18N.t("admin.savedOk"), "success");
      renderAdmin();
      renderToday();
    });
    el("admin-clear-absence-btn").addEventListener("click", async function () {
      const d = el("admin-absence-date").value;
      if (!d) return;
      state.absencesMap = await window.DataService.saveAbsencesForDate(d, []);
      toast(window.I18N.t("admin.savedOk"), "success");
      renderAdmin();
      renderToday();
    });
    el("admin-holiday-year").addEventListener("change", function (e) {
      state.holidayYear = Number(e.target.value);
      renderAdminHolidays();
    });
    el("admin-holiday-add-btn").addEventListener("click", async function () {
      const d = el("admin-holiday-date").value;
      if (!d) { toast(window.I18N.t("admin.holidayNeedDate"), "error"); return; }
      const name = el("admin-holiday-name").value.trim() || "Feriado";
      await window.DataService.saveHolidayOverride(d, true, name);
      el("admin-holiday-name").value = "";
      state.holidayYear = Number(d.slice(0, 4));
      await refreshAfterHolidayChange();
    });
    el("admin-holidays-list").addEventListener("click", async function (e) {
      const btn = e.target.closest("[data-hol-action]");
      if (!btn) return;
      const d = btn.getAttribute("data-hol-date");
      const act = btn.getAttribute("data-hol-action");
      if (act === "disable") {
        await window.DataService.saveHolidayOverride(d, false, "");
      } else {
        await window.DataService.removeHolidayOverride(d);
      }
      await refreshAfterHolidayChange();
    });
    el("admin-friday-select").addEventListener("change", function (e) {
      const fri = e.target.value;
      const existing = state.drawsMap[fri];
      el("admin-joumoaa-override").value = existing ? existing.joumoaaAgent : window.ShiftEngine.getDefaultJoumoaaAgent(fri);
      renderAdminFridayPreview(fri);
    });
    el("admin-run-draw-btn").addEventListener("click", async function () {
      const fri = el("admin-friday-select").value;
      const jou = el("admin-joumoaa-override").value;
      const draw = await window.DataService.adminSaveFridayDraw(fri, jou, state.absencesMap, state.drawsMap);
      state.drawsMap[fri] = draw;
      toast(window.I18N.t("admin.savedOk"), "success");
      renderAdminFridayPreview(fri);
      renderToday();
    });
    el("admin-redraw-btn").addEventListener("click", async function () {
      const fri = el("admin-friday-select").value;
      const jou = el("admin-joumoaa-override").value;
      const draw = await window.DataService.adminSaveFridayDraw(fri, jou, state.absencesMap, state.drawsMap);
      state.drawsMap[fri] = draw;
      toast(window.I18N.t("admin.savedOk"), "success");
      renderAdminFridayPreview(fri);
      renderToday();
    });

    // Chat sub-view switch (Team Chat vs Private WhatsApp & Messenger)
    document.addEventListener("click", function (e) {
      const chatViewBtn = e.target.closest("[data-chat-view]");
      if (chatViewBtn) {
        state.chatView = chatViewBtn.getAttribute("data-chat-view");
        renderMessagingIntegrations();
      }
    });

    // Private WhatsApp & Messenger connectors
    el("wa-connect-form").addEventListener("submit", function (e) {
      e.preventDefault();
      window.MessagingService.connectChannel("whatsapp", {
        phone: el("wa-phone").value.trim(),
        displayName: el("wa-name").value.trim() || state.user.name,
        webhookUrl: el("wa-webhook").value.trim()
      });
      toast("WhatsApp ligado de forma privada à sua conta!", "success");
      renderMessagingIntegrations();
    });

    el("wa-disconnect-btn").addEventListener("click", function () {
      window.MessagingService.disconnectChannel("whatsapp");
      toast("WhatsApp desligado.", "info");
      renderMessagingIntegrations();
    });

    el("wa-sync-btn").addEventListener("click", async function () {
      try {
        const res = await window.MessagingService.syncFromWebhook("whatsapp");
        toast(res.added + " mensagem(ns) WhatsApp recebida(s).", "success");
        renderMessagingIntegrations();
      } catch (err) {
        toast("Erro ao sincronizar WhatsApp: " + err.message, "error");
      }
    });

    el("fb-connect-form").addEventListener("submit", function (e) {
      e.preventDefault();
      window.MessagingService.connectChannel("messenger", {
        accountName: el("fb-account").value.trim(),
        pageId: el("fb-page-id").value.trim(),
        webhookUrl: el("fb-webhook").value.trim()
      });
      toast("Facebook Messenger ligado de forma privada!", "success");
      renderMessagingIntegrations();
    });

    el("fb-disconnect-btn").addEventListener("click", function () {
      window.MessagingService.disconnectChannel("messenger");
      toast("Facebook Messenger desligado.", "info");
      renderMessagingIntegrations();
    });

    el("fb-sync-btn").addEventListener("click", async function () {
      try {
        const res = await window.MessagingService.syncFromWebhook("messenger");
        toast(res.added + " mensagem(ns) Messenger recebida(s).", "success");
        renderMessagingIntegrations();
      } catch (err) {
        toast("Erro ao sincronizar Messenger: " + err.message, "error");
      }
    });

    el("msg-inbox-filter").addEventListener("change", function () {
      renderMessagingIntegrations();
    });

    el("msg-import-file").addEventListener("change", function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        const isAudio = (file.type || "").startsWith("audio/");
        window.MessagingService.addIncomingMessage({
          channel: el("msg-inbox-filter").value === "messenger" ? "messenger" : "whatsapp",
          senderName: "Contacto Externo",
          senderHandle: file.name,
          msgType: isAudio ? "audio" : "file",
          text: isAudio ? "Nota de voz recebida (" + file.name + ")" : "Ficheiro recebido: " + file.name,
          audioUrl: isAudio ? reader.result : "",
          fileName: file.name,
          fileType: file.type || "application/octet-stream",
          fileSize: file.size,
          fileUrl: reader.result
        });
        renderMessagingIntegrations();
        toast("Ficheiro/áudio recebido na caixa privada!", "success");
      };
      reader.readAsDataURL(file);
      e.target.value = "";
    });

    // Lusophone Job Offers tab
    el("jobs-refresh-btn").addEventListener("click", function () {
      renderJobs(true);
    });
    el("jobs-search-input").addEventListener("input", function () {
      renderJobs(false);
    });
    el("jobs-sector-filter").addEventListener("change", function () {
      renderJobs(false);
    });

    // Admin: Create & Manage Agent Accounts
    el("admin-create-agent-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        const pseudo = el("new-agent-id").value.trim();
        await window.DataService.createAgentAccount({
          name: pseudo,
          id: pseudo,
          password: el("new-agent-password").value
        });
        e.target.reset();
        toast("Agent ajouté avec succès !", "success");
        populateStaticSelects();
        await renderAdminAgents();
        renderToday();
      } catch (err) {
        toast(err.message || "Erro ao criar conta", "error");
      }
    });

    document.addEventListener("click", async function (e) {
      const editBtn = e.target.closest("[data-edit-agent]");
      if (editBtn) {
        const id = editBtn.getAttribute("data-edit-agent");
        const agents = await window.DataService.getAgents(true);
        const ag = agents.find(function (a) { return a.id === id; });
        if (!ag) return;
        const newName = window.prompt("Nome do agente:", ag.name);
        if (newName === null) return;
        const newEmail = window.prompt("E-mail de acesso:", ag.email || "");
        if (newEmail === null) return;
        const newPass = window.prompt("Nova palavra-passe (deixe vazio para manter):", "");
        await window.DataService.updateAgentAccount(id, {
          name: newName,
          email: newEmail,
          password: newPass || undefined
        });
        toast("Conta atualizada!", "success");
        populateStaticSelects();
        await renderAdminAgents();
        return;
      }

      const toggleBtn = e.target.closest("[data-toggle-agent]");
      if (toggleBtn) {
        const id = toggleBtn.getAttribute("data-toggle-agent");
        const agents = await window.DataService.getAgents(true);
        const ag = agents.find(function (a) { return a.id === id; });
        if (!ag) return;
        await window.DataService.updateAgentAccount(id, { active: ag.active === false });
        toast(ag.active === false ? "Agente ativado!" : "Agente desativado.", "info");
        populateStaticSelects();
        await renderAdminAgents();
        return;
      }

      const delBtn = e.target.closest("[data-delete-agent]");
      if (delBtn) {
        const id = delBtn.getAttribute("data-delete-agent");
        if (!window.confirm("Eliminar a conta do agente '" + id + "'?")) return;
        try {
          await window.DataService.deleteAgentAccount(id);
          toast("Conta eliminada.", "info");
          populateStaticSelects();
          await renderAdminAgents();
        } catch (err) {
          toast(err.message, "error");
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
