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
  var views = ["landing", "auth", "today", "history"];

  function currentRoute() {
    var hash = (location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return views.indexOf(hash) > -1 ? hash : state.user ? "today" : "landing";
  }

  function render() {
    if (!state.ready) return;
    var route = currentRoute();

    // Auth gates.
    if (!state.user && (route === "today" || route === "history")) {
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
      : route === "auth" ? "Sign in — Daybook"
      : "Daybook — Track Workouts, Journaling, Spending & Job Applications";

    if (route === "today") loadEntry();
    if (route === "history") loadHistory();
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
  $("entry-date").max = todayISO();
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
        '</span><button class="btn btn-ghost btn-sm delete-btn" data-delete="' + esc(row.entry_date) +
        '">Delete</button></div>' +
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
    var button = event.target.closest("[data-delete]");
    if (!button) return;
    var date = button.dataset.delete;
    if (!confirm("Delete the entry for " + prettyDate(date) + "?")) return;
    var res = await db.from("daily_entries").delete().eq("entry_date", date);
    if (res.error) { toast(res.error.message); return; }
    toast("Entry deleted");
    loadHistory();
  });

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
