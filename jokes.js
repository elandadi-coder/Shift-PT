// ============================================================================
// Shifts SRP - PT | Loisirs : Blague du jour (1 blague / agent / jour, note 1-10)
// ============================================================================
(function () {
  let ctx = null;
  let data = { jokes: [], ratings: [] };
  let pollTimer = null;

  function t(k) { return window.I18N.t(k); }
  function esc(s) { return ctx.escapeHtml(s); }
  function today() { return window.ShiftEngine.getMoroccoNowParts().dateStr; }

  function statsFor(joke) {
    const rs = data.ratings.filter(function (r) { return r.joke_id === joke.id; });
    const sum = rs.reduce(function (a, r) { return a + Number(r.score); }, 0);
    return { n: rs.length, avg: rs.length ? sum / rs.length : null, ratings: rs };
  }

  function rankJokes(jokes) {
    return jokes.map(function (j) { return { joke: j, st: statsFor(j) }; })
      .sort(function (a, b) {
        const av = a.st.avg === null ? -1 : a.st.avg;
        const bv = b.st.avg === null ? -1 : b.st.avg;
        if (bv !== av) return bv - av;
        if (b.st.n !== a.st.n) return b.st.n - a.st.n;
        return a.joke.created_at < b.joke.created_at ? -1 : 1;
      });
  }

  function fmtAvg(st) {
    return st.avg === null ? "–" : st.avg.toFixed(2).replace(/\.?0+$/, "");
  }

  function agentName(id) {
    const a = ctx.getAgent(id);
    return (a && a.name) || id;
  }

  function medal(i) { return i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : (i + 1) + "º"; }

  function rankRows(ranked) {
    return ranked.map(function (r, i) {
      const noVote = r.st.n === 0;
      return '<div class="friday-slot-row ' + (i === 0 && !noVote ? "first" : "") + '">' +
        '<span>' + medal(i) + ' <strong>' + esc(agentName(r.joke.author_id)) + '</strong></span>' +
        '<strong>' + (noVote ? esc(t("jokes.noScoreYet")) : fmtAvg(r.st) + ' / 10') + '</strong>' +
        '<span class="muted-text">' + r.st.n + ' ' + esc(t(r.st.n === 1 ? "jokes.vote" : "jokes.votes")) + '</span></div>';
    }).join("");
  }

  function jokeCard(entry, isToday) {
    const j = entry.joke, st = entry.st, me = ctx.getUser().id;
    const mine = j.author_id === me;
    const myRating = st.ratings.find(function (r) { return r.rater_id === me; });
    let action = "";
    if (mine) {
      action = '<span class="meta-chip">' + esc(t("jokes.ownJoke")) + '</span>';
    } else if (myRating) {
      action = '<span class="meta-chip">⭐ ' + esc(t("jokes.yourScore")) + ': <strong>' + myRating.score + '</strong></span>';
    } else if (isToday) {
      let b = "";
      for (let i = 1; i <= 10; i++) {
        b += '<button type="button" class="joke-score-btn" data-joke-id="' + esc(j.id) + '" data-joke-score="' + i + '">' + i + '</button>';
      }
      action = '<div class="muted-text" style="margin-bottom:6px">' + esc(t("jokes.rateTip")) + '</div><div class="joke-score-row">' + b + '</div>';
    }
    const ag = ctx.getAgent(j.author_id) || {};
    return '<div class="joke-card">' +
      '<div class="joke-head"><span class="avatar-mini" style="background:' + esc(ag.color || "#046A38") + '">' + esc(ag.initials || "?") + '</span>' +
      '<strong>' + esc(agentName(j.author_id)) + '</strong>' +
      '<span class="joke-avg">' + (st.n ? '⭐ ' + fmtAvg(st) + ' <small>(' + st.n + ')</small>' : '<small>' + esc(t("jokes.noScoreYet")) + '</small>') + '</span></div>' +
      '<p class="joke-body">' + esc(j.body).replace(/\n/g, "<br>") + '</p>' +
      '<div class="joke-actions">' + action + '</div></div>';
  }

  function overallBoard() {
    const byDay = {};
    data.jokes.forEach(function (j) { (byDay[j.joke_date] = byDay[j.joke_date] || []).push(j); });
    const board = {};
    function ensure(id) { return (board[id] = board[id] || { id: id, wins: 0, jokes: 0, sum: 0, n: 0 }); }
    const td = today();
    Object.keys(byDay).forEach(function (d) {
      const ranked = rankJokes(byDay[d]);
      ranked.forEach(function (r) {
        const b = ensure(r.joke.author_id);
        b.jokes++;
        if (r.st.avg !== null) { b.sum += r.st.avg; b.n++; }
      });
      if (d < td && ranked.length && ranked[0].st.n > 0) ensure(ranked[0].joke.author_id).wins++;
    });
    return Object.keys(board).map(function (k) { return board[k]; }).sort(function (a, b) {
      if (b.wins !== a.wins) return b.wins - a.wins;
      return (b.n ? b.sum / b.n : 0) - (a.n ? a.sum / a.n : 0);
    });
  }

  function draw() {
    const root = document.getElementById("jokes-root");
    if (!root || !ctx.getUser()) return;
    const me = ctx.getUser().id, td = today();
    const todays = data.jokes.filter(function (j) { return j.joke_date === td; });
    const posted = todays.some(function (j) { return j.author_id === me; });
    const rankedToday = rankJokes(todays);

    let html = '<div class="card"><h3>😂 ' + esc(t("jokes.title")) + '</h3><p class="muted-text">' + esc(t("jokes.desc")) + '</p>';
    if (posted) {
      html += '<p class="status-pill locked" style="display:inline-block">' + esc(t("jokes.alreadyPosted")) + '</p>';
    } else {
      html += '<textarea id="joke-input" class="joke-input" maxlength="1000" rows="3" placeholder="' + esc(t("jokes.placeholder")) + '"></textarea>' +
        '<div style="display:flex;gap:10px;align-items:center;margin-top:8px"><button type="button" id="joke-submit" class="btn btn-primary btn-sm">' + esc(t("jokes.share")) + '</button>' +
        '<span class="muted-text" id="joke-count">0/1000 ' + esc(t("jokes.chars")) + '</span></div>';
    }
    html += '</div>';

    html += '<div class="admin-grid"><div class="card"><h3>' + esc(t("jokes.today")) + '</h3>' +
      (todays.length ? '<div class="joke-list">' + rankedToday.map(function (r) { return jokeCard(r, true); }).join("") + '</div>'
        : '<p class="muted-text">' + esc(t("jokes.noJokes")) + '</p>') + '</div>';

    html += '<div class="card"><h3>' + esc(t("jokes.liveRanking")) + '</h3>' +
      (todays.length ? '<div class="friday-info-list">' + rankRows(rankedToday) + '</div>' : '<p class="muted-text">–</p>') +
      '<h3 style="margin-top:18px">' + esc(t("jokes.overall")) + '</h3>';
    const board = overallBoard();
    html += board.length ? '<div class="friday-info-list">' + board.map(function (b, i) {
      return '<div class="friday-slot-row ' + (i === 0 && b.wins > 0 ? "first" : "") + '"><span>' + medal(i) + ' <strong>' + esc(agentName(b.id)) + '</strong></span>' +
        '<span>🏆 ' + b.wins + ' ' + esc(t("jokes.wins")) + '</span>' +
        '<span class="muted-text">' + esc(t("jokes.avg")) + ' ' + (b.n ? (b.sum / b.n).toFixed(2) : "–") + ' · ' + b.jokes + ' ' + esc(t("jokes.count")) + '</span></div>';
    }).join("") + '</div>' : '<p class="muted-text">–</p>';
    html += '</div></div>';

    // History: previous days (final results)
    const days = Array.from(new Set(data.jokes.map(function (j) { return j.joke_date; })))
      .filter(function (d) { return d < td; }).sort().reverse().slice(0, 7);
    html += '<div class="card"><h3>' + esc(t("jokes.history")) + '</h3>';
    if (!days.length) {
      html += '<p class="muted-text">' + esc(t("jokes.noHistory")) + '</p>';
    } else {
      html += days.map(function (d) {
        const ranked = rankJokes(data.jokes.filter(function (j) { return j.joke_date === d; }));
        const w = ranked[0] && ranked[0].st.n > 0 ? ranked[0] : null;
        return '<details class="joke-day"' + (d === days[0] ? " open" : "") + '><summary><strong>' + esc(ctx.formatDisplayDate(d)) + '</strong>' +
          (w ? ' — 🥇 ' + esc(agentName(w.joke.author_id)) + ' (' + fmtAvg(w.st) + '/10)' : '') + '</summary>' +
          '<div class="friday-info-list">' + rankRows(ranked) + '</div>' +
          '<div class="joke-list">' + ranked.map(function (r) { return jokeCard(r, false); }).join("") + '</div></details>';
      }).join("");
    }
    html += '</div>';
    root.innerHTML = html;
  }

  async function refresh() {
    try {
      data = await window.DataService.getJokesData();
    } catch (e) {
      console.error("Jokes load error:", e);
      const root = document.getElementById("jokes-root");
      if (root) root.innerHTML = '<div class="card"><p style="color:var(--pt-red)">' + esc(t("jokes.errGeneric")) + '<br><small>' + esc(e.message || "") + '</small></p></div>';
      return;
    }
    draw();
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(function () {
      const root = document.getElementById("cw-view-jokes");
      if (root && root.classList.contains("active") && !document.hidden) refresh();
    }, 20000);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  function bind() {
    const root = document.getElementById("jokes-root");
    if (!root || root.dataset.bound) return;
    root.dataset.bound = "1";
    root.addEventListener("input", function (e) {
      if (e.target.id === "joke-input") {
        document.getElementById("joke-count").textContent = e.target.value.length + "/1000 " + t("jokes.chars");
      }
    });
    root.addEventListener("click", async function (e) {
      const sub = e.target.closest("#joke-submit");
      if (sub) {
        const text = document.getElementById("joke-input").value.trim();
        if (text.length < 3) return;
        sub.disabled = true;
        try {
          await window.DataService.addJoke(text);
          ctx.toast(t("jokes.posted"), "success");
        } catch (err) {
          ctx.toast(err.message === "ALREADY_POSTED" ? t("jokes.errPosted") : (t("jokes.errGeneric") + " " + (err.message || "")), "error");
        }
        refresh();
        return;
      }
      const sc = e.target.closest("[data-joke-score]");
      if (sc) {
        sc.disabled = true;
        try {
          await window.DataService.rateJoke(sc.getAttribute("data-joke-id"), Number(sc.getAttribute("data-joke-score")));
          ctx.toast(t("jokes.rated"), "success");
        } catch (err) {
          ctx.toast(err.message === "ALREADY_RATED" ? t("jokes.errRated") : (t("jokes.errGeneric") + " " + (err.message || "")), "error");
        }
        refresh();
      }
    });
  }

  window.JokesUI = {
    init: function (c) { ctx = c; bind(); startPolling(); },
    render: function () { if (ctx) { bind(); refresh(); } },
    refresh: function () { if (ctx) refresh(); }
  };
})();
