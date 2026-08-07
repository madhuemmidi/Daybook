/* ==========================================================================
   Daybook — plain JavaScript app (no build step, no framework)
   Handles: auth (email + password, Google), hash routing, daily check-in
   CRUD against the hosted database.
   ========================================================================== */
(function () {
  "use strict";

  var cfg = window.DAYBOOK_CONFIG;
  var db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  var $ = function (id) { return document.getElementById(id); };
  var state = { user: null, mode: "signin", ready: false };

  /* ------------------------------- helpers ------------------------------- */
  function todayISO() {
    var d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function prettyDate(iso, opts) {
    return new Date(iso + "T00:00:00").toLocaleDateString(undefined,
      opts || { weekday: "long", month: "long", day: "numeric" });
  }

  var toastTimer;
  function toast(message) {
    var el = $("toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  function num(value) {
    var parsed = Number(value);
    return isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function esc(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ------------------------------- landing ------------------------------- */

  var trackers = [
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11\"/></svg>", "Workouts", "Minutes moved and what you did"],
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 4h11l5 5v11H4z\"/><path d=\"M8 10h6M8 14h6\"/></svg>", "Journaling", "Time spent writing it out"],
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 3v8a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-2 5 0 7v11\"/></svg>", "Food", "Meals and rough calories"],
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"6\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M16 12.5h2\"/></svg>", "Spending", "What today cost you"],
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"8\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M9 8V5h6v3\"/></svg>", "Applications", "Jobs you applied to"],
    ["<svg class=\"ico\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 6h7M4 12h7M4 18h7M15 7l2 2 4-4M15 16l2 2 4-4\"/></svg>", "Tomorrow", "What you want to get done next"]
  ];

  $("tracker-grid").innerHTML = trackers.map(function (t) {
    return (
      '<div class="paper tracker"><span class="bubble">' + t[0] + "</span><div>" +
      '<p class="t-label">' + t[1] + '</p><p class="t-detail">' + t[2] + "</p></div></div>"
    );
  }).join("");

  /* ------------------------------- routing ------------------------------- */
  var views = ["landing", "auth", "today", "history", "trends"];

  function currentRoute() {
    var hash = (location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return views.indexOf(hash) > -1 ? hash : state.user ? "today" : "landing";
  }

  function render() {
    if (!state.ready) return;
    var route = currentRoute();

    // Auth gates.
    if (!state.user && (route === "today" || route === "history" || route === "trends")) {
      location.hash = "#/auth";
      return;
    }
    if (state.user && (route === "auth" || route === "landing")) {
      location.hash = "#/today";
      return;
    }

    views.forEach(function (name) {
      $("view-" + name).classList.toggle("hidden", name !== route);
    });

    $("app-header").classList.toggle("hidden", !state.user);
    if (state.user) $("user-email").textContent = state.user.email || "";
    Array.prototype.forEach.call(document.querySelectorAll("[data-nav]"), function (link) {
      if (link.dataset.nav === route) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    document.title =
      route === "today" ? "Today's check-in — Daybook"
      : route === "history" ? "History — Daybook"
      : route === "trends" ? "Monthly trends — Daybook"
      : route === "auth" ? "Sign in — Daybook"
      : "Daybook — Track Workouts, Journaling, Spending & Job Applications";

    if (route === "today") loadEntry();
    if (route === "history") loadHistory();
    if (route === "trends") loadTrends();
  }

  window.addEventListener("hashchange", render);

  /* -------------------------------- auth -------------------------------- */
  function setAuthMode(mode) {
    state.mode = mode;
    var signup = mode === "signup";
    $("auth-title").textContent = signup ? "Create your Daybook" : "Welcome back";
    $("auth-sub").textContent = signup
      ? "One account, one private check-in log."
      : "Sign in to open today's check-in.";
    $("auth-submit").textContent = signup ? "Create account" : "Sign in";
    $("name-field").hidden = !signup;
    $("password").setAttribute("autocomplete", signup ? "new-password" : "current-password");
    $("auth-switch-text").textContent = signup ? "Already have an account?" : "New here?";
    $("auth-switch").textContent = signup ? "Sign in instead" : "Create an account";
    showAuthMsg("");
  }

  function showAuthMsg(text, kind) {
    var el = $("auth-msg");
    el.textContent = text;
    el.className = "msg " + (kind || "");
    el.hidden = !text;
  }

  $("auth-switch").addEventListener("click", function () {
    setAuthMode(state.mode === "signup" ? "signin" : "signup");
  });

  $("auth-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    var button = $("auth-submit");
    button.disabled = true;
    showAuthMsg("");

    var email = $("email").value.trim();
    var password = $("password").value;

    try {
      if (state.mode === "signup") {
        var result = await db.auth.signUp({
          email: email,
          password: password,
          options: {
            emailRedirectTo: location.origin + location.pathname,
            data: { display_name: $("display_name").value.trim() || email.split("@")[0] },
          },
        });
        if (result.error) throw result.error;
        if (!result.data.session) {
          showAuthMsg("Check your email to confirm your account, then sign in.", "ok");
        }
      } else {
        var signIn = await db.auth.signInWithPassword({ email: email, password: password });
        if (signIn.error) throw signIn.error;
      }
    } catch (error) {
      showAuthMsg(error.message || "Something went wrong", "error");
    } finally {
      button.disabled = false;
    }
  });

  $("google-btn").addEventListener("click", async function () {
    var result = await db.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname },
    });
    if (result.error) showAuthMsg(result.error.message, "error");
  });

  $("sign-out").addEventListener("click", async function () {
    await db.auth.signOut();
    location.hash = "#/landing";
  });

  /* ---------------------------- today's entry ---------------------------- */
  var fields = [
    "workout_minutes", "workout_notes", "journal_minutes", "meals_notes", "calories",
    "money_spent", "job_applications", "job_followups", "job_to_apply", "job_notes",
    "tomorrow_todos", "notes",
  ];
  var numericFields = [
    "workout_minutes", "journal_minutes", "calories", "money_spent", "job_applications",
  ];

  $("entry-date").value = todayISO();
  $("entry-date").addEventListener("change", loadEntry);

  function clearForm() {
    fields.forEach(function (name) { $(name).value = ""; });
  }

  async function loadEntry() {
    var date = $("entry-date").value || todayISO();
    $("today-heading").textContent = prettyDate(date);
    $("entry-status").textContent = "Loading…";
    clearForm();

    var res = await db.from("daily_entries").select("*").eq("entry_date", date).maybeSingle();
    if (res.error) {
      $("entry-status").textContent = "";
      toast(res.error.message);
      return;
    }
    var entry = res.data;
    $("entry-status").textContent = entry ? "Saved entry loaded" : "Nothing logged yet";
    if (!entry) return;
    fields.forEach(function (name) {
      var value = entry[name];
      if (value === null || value === undefined) return;
      if (numericFields.indexOf(name) > -1 && Number(value) === 0) return;
      $(name).value = value;
    });
  }

  $("entry-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!state.user) return;
    var button = $("save-btn");
    button.disabled = true;

    var date = $("entry-date").value || todayISO();
    var payload = { user_id: state.user.id, entry_date: date };
    fields.forEach(function (name) {
      payload[name] = numericFields.indexOf(name) > -1
        ? num($(name).value)
        : $(name).value.trim().slice(0, 1000);
    });

    var res = await db.from("daily_entries").upsert(payload, { onConflict: "user_id,entry_date" });
    button.disabled = false;
    if (res.error) { toast(res.error.message); return; }
    $("entry-status").textContent = "Saved";
    toast("Saved for " + prettyDate(date, { month: "short", day: "numeric" }));
  });

  /* ------------------------------- history ------------------------------- */
  async function loadHistory() {
    $("history-list").innerHTML = '<p class="muted small">Loading…</p>';
    var res = await db.from("daily_entries").select("*").order("entry_date", { ascending: false });
    if (res.error) { $("history-list").innerHTML = '<p class="msg error">' + esc(res.error.message) + "</p>"; return; }

    var rows = res.data || [];
    var total = function (key) {
      return rows.reduce(function (sum, row) { return sum + Number(row[key] || 0); }, 0);
    };

    $("stats").innerHTML = [
      ["Days logged", rows.length],
      ["Workout min", total("workout_minutes")],
      ["Journal min", total("journal_minutes")],
      ["Applications", total("job_applications")],
    ].map(function (stat) {
      return '<div class="paper stat"><div class="stat-value">' + stat[1] +
        '</div><div class="stat-label">' + stat[0] + "</div></div>";
    }).join("");

    if (!rows.length) {
      $("history-list").innerHTML =
        '<div class="paper entry"><p class="muted">No entries yet. Fill in <a href="#/today">today\'s check-in</a> to get started.</p></div>';
      return;
    }

    $("history-list").innerHTML = rows.map(function (row) {
      var pairs = [
        ["Workout", row.workout_minutes ? row.workout_minutes + " min" + (row.workout_notes ? " · " + row.workout_notes : "") : null],
        ["Journaling", row.journal_minutes ? row.journal_minutes + " min" : null],
        ["Food", [row.calories ? row.calories + " kcal" : null, row.meals_notes].filter(Boolean).join(" · ") || null],
        ["Spent", Number(row.money_spent) ? Number(row.money_spent).toFixed(2) : null],
        ["Applications", row.job_applications || null],
        ["Follow up", row.job_followups || null],
        ["Apply next", row.job_to_apply || null],
        ["Job notes", row.job_notes || null],
        ["Tomorrow", row.tomorrow_todos || null],
        ["Notes", row.notes || null],
      ].filter(function (pair) { return pair[1]; });

      return (
        '<article class="paper entry"><div class="entry-head"><span class="entry-date">' +
        esc(prettyDate(row.entry_date, { weekday: "short", month: "long", day: "numeric", year: "numeric" })) +
        '</span><span class="entry-actions">' +
        '<button class="btn btn-outline btn-sm edit-btn" data-edit="' + esc(row.entry_date) + '">Edit</button>' +
        '<button class="btn btn-ghost btn-sm delete-btn" data-delete="' + esc(row.entry_date) + '">Delete</button>' +
        '</span></div>' +
        (pairs.length
          ? '<dl class="entry-grid">' + pairs.map(function (pair) {
              return "<div><dt>" + esc(pair[0]) + "</dt><dd>" + esc(pair[1]) + "</dd></div>";
            }).join("") + "</dl>"
          : '<p class="muted small">Empty entry</p>') +
        "</article>"
      );
    }).join("");
  }

  $("history-list").addEventListener("click", async function (event) {
    var editBtn = event.target.closest("[data-edit]");
    if (editBtn) {
      $("entry-date").value = editBtn.dataset.edit;
      location.hash = "#/today";
      if (currentRoute() === "today") loadEntry();
      return;
    }
    var button = event.target.closest("[data-delete]");
    if (!button) return;
    var date = button.dataset.delete;
    if (!confirm("Delete the entry for " + prettyDate(date) + "?")) return;
    var res = await db.from("daily_entries").delete().eq("entry_date", date);
    if (res.error) { toast(res.error.message); return; }
    toast("Entry deleted");
    loadHistory();
  });


  /* ------------------------------- trends -------------------------------- */
  var METRICS = [
    { key: "workout_minutes", title: "Workout minutes", unit: "min", sum: true },
    { key: "journal_minutes", title: "Journaling minutes", unit: "min", sum: true },
    { key: "calories", title: "Calories", unit: "kcal", sum: false },
    { key: "money_spent", title: "Money spent", unit: "", sum: true },
    { key: "job_applications", title: "Job applications", unit: "", sum: true }
  ];

  function monthISO() { return todayISO().slice(0, 7); }

  $("trend-month").value = monthISO();
  $("trend-month").addEventListener("change", loadTrends);

  function daysInMonth(month) {
    var parts = month.split("-");
    return new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
  }

  function niceMax(value) {
    if (value <= 0) return 1;
    var mag = Math.pow(10, Math.floor(Math.log10(value)));
    var steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) {
      if (value <= steps[i] * mag) return steps[i] * mag;
    }
    return 10 * mag;
  }

  function fmt(value) {
    return Math.round(value * 100) / 100;
  }

  function chartSVG(values, days, max) {
    var W = 720, H = 200, padL = 34, padR = 8, padT = 10, padB = 22;
    var innerW = W - padL - padR, innerH = H - padT - padB;
    var step = innerW / days;
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" preserveAspectRatio="none">';

    for (var t = 0; t <= 4; t++) {
      var y = padT + (innerH * t) / 4;
      var label = fmt(max - (max * t) / 4);
      svg += '<line class="grid-line" x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '"/>';
      svg += '<text class="axis-text" x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end">' + label + "</text>";
    }

    for (var d = 0; d < days; d++) {
      var v = values[d] || 0;
      var h = max > 0 ? (v / max) * innerH : 0;
      var bw = Math.max(step - 2.5, 1.5);
      var x = padL + d * step + (step - bw) / 2;
      if (v > 0) {
        svg += '<rect class="bar" x="' + x.toFixed(2) + '" y="' + (padT + innerH - h).toFixed(2) +
          '" width="' + bw.toFixed(2) + '" height="' + h.toFixed(2) + '" rx="1.5"><title>Day ' +
          (d + 1) + ": " + fmt(v) + "</title></rect>";
      }
      if (d === 0 || (d + 1) % 5 === 0 || d === days - 1) {
        svg += '<text class="axis-text" x="' + (padL + d * step + step / 2).toFixed(2) + '" y="' +
          (H - 7) + '" text-anchor="middle">' + (d + 1) + "</text>";
      }
    }
    return svg + "</svg>";
  }

  async function loadTrends() {
    var month = $("trend-month").value || monthISO();
    var days = daysInMonth(month);
    var start = month + "-01";
    var end = month + "-" + String(days).padStart(2, "0");
    $("trends-heading").textContent = new Date(start + "T00:00:00")
      .toLocaleDateString(undefined, { month: "long", year: "numeric" });
    $("charts").innerHTML = '<p class="muted small">Loading…</p>';

    var res = await db.from("daily_entries").select("*")
      .gte("entry_date", start).lte("entry_date", end).order("entry_date", { ascending: true });
    if (res.error) {
      $("charts").innerHTML = '<p class="msg error">' + esc(res.error.message) + "</p>";
      return;
    }
    var rows = res.data || [];
    if (!rows.length) {
      $("charts").innerHTML =
        '<div class="paper entry"><p class="muted">Nothing logged this month yet. Add a <a href="#/today">check-in</a> and the graphs fill in.</p></div>';
      return;
    }

    $("charts").innerHTML = METRICS.map(function (m) {
      var values = new Array(days).fill(0);
      rows.forEach(function (row) {
        var day = Number(row.entry_date.slice(8, 10));
        values[day - 1] = Number(row[m.key] || 0);
      });
      var loggedDays = values.filter(function (v) { return v > 0; }).length;
      var total = values.reduce(function (s, v) { return s + v; }, 0);
      var max = niceMax(Math.max.apply(null, values));
      var meta = m.sum
        ? "Total " + fmt(total) + (m.unit ? " " + m.unit : "") + " · avg " +
          fmt(loggedDays ? total / loggedDays : 0) + "/logged day"
        : "Avg " + fmt(loggedDays ? total / loggedDays : 0) + (m.unit ? " " + m.unit : "") +
          " across " + loggedDays + " logged day" + (loggedDays === 1 ? "" : "s");
      return '<section class="paper chart"><div class="chart-head"><span class="chart-title">' +
        esc(m.title) + '</span><span class="chart-meta">' + esc(meta) + "</span></div>" +
        chartSVG(values, days, max) + "</section>";
    }).join("");
  }

  /* ------------------------------ bootstrap ------------------------------ */
  setAuthMode("signin");

  db.auth.onAuthStateChange(function (_event, session) {
    state.user = session ? session.user : null;
    state.ready = true;
    render();
  });

  db.auth.getSession().then(function (res) {
    state.user = res.data.session ? res.data.session.user : null;
    state.ready = true;
    render();
  });
})();
