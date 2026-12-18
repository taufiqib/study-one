/*
 * מערכת לימוד למבחנים – לוגיקת האתר.
 * הנתונים מגיעים מ-data/manifest.js ומקובצי הנושאים (data/<קורס>/topic-XX.js).
 * כל פריט בנושא יכול לשאת session (מספר שיעור), וכך האתר מציג גם לפי שיעורים וגם לפי נושאים.
 */
(function () {
  "use strict";

  const S = { manifest: null, courses: new Map() };
  const md = (s, o) => window.renderMarkdown(s, o);
  const il = (s) => window.renderInline(s || "");
  const esc = (s) => window.escapeHtml(s == null ? "" : s);
  const $ = (sel) => document.querySelector(sel);

  /* ---------- API לקובצי הנושאים ---------- */
  const LISTS = ["sections", "terms", "emphasized", "not_in_slides", "formulas", "questions"];
  function addTopic(courseId, t) {
    const c = S.courses.get(courseId);
    if (!c) { console.warn(`[STUDY] קורס לא מוכר: "${courseId}" – בדוק את data/manifest.js`); return; }
    // אותו מספר נושא בכמה קבצים = המשך של אותו נושא (למשל כשהנושא נמשך לנושא הבא)
    const ex = t.number != null && c.lessons.find((x) => x.number === t.number);
    if (ex) {
      LISTS.forEach((k) => { ex[k] = ex[k].concat(t[k] || []); });
      if (t.lessons) ex.lessons = [ex.lessons, t.lessons].filter(Boolean).join(", ");
      if (t.overview) ex.overview = t.overview;
      if ("status" in t) ex.status = t.status;
      return;
    }
    c.lessons.push(Object.assign(
      { number: c.lessons.length + 1, title: "", lessons: "", date: "", status: "", overview: "",
        sections: [], terms: [], emphasized: [], not_in_slides: [], formulas: [], questions: [] },
      t, { courseId }
    ));
  }
  // תמצית למבחן (ועוד פרטים) לשיעור: STUDY.addSession("857", { number: 3, digest: `...`, title, date })
  function addSession(courseId, s) {
    const c = S.courses.get(courseId);
    if (!c || s.number == null) { console.warn("[STUDY] addSession: קורס או מספר שיעור חסר", courseId); return; }
    c.sessionInfo = c.sessionInfo || {};
    c.sessionInfo[s.number] = Object.assign(c.sessionInfo[s.number] || {}, s);
  }
  // הסבר בפשטות, לפני התמצית: STUDY.addSession("962", { number: 1, simple: `...` }). מספר 0 = הסבר על הקורס כולו.
  const simpleBox = (text, label) => `<div class="simple-box"><div class="simple-label">${label}</div>${md(text, { headingBase: 3 })}</div>`;
  function setPlan(p) { S.plan = p; }
  window.STUDY = { addTopic, addLesson: addTopic, addSession, setPlan };

  /* ---------- שמירה מקומית (התקדמות, טעויות, ערכת צבע) ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem("studyhub:" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("studyhub:" + k, JSON.stringify(v)); } catch (e) { /* לא זמין */ } },
  };
  const learned = () => store.get("learned", {});
  const mistakes = () => store.get("mistakes", {});

  /* ---------- טעינה ---------- */
  function loadScript(src) {
    return new Promise((res) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => res(true);
      s.onerror = () => { console.warn("[STUDY] לא נטען:", src); res(false); };
      document.body.appendChild(s);
    });
  }

  async function init() {
    const m = window.STUDY_MANIFEST;
    if (!m) { $("#main").innerHTML = "<p>חסר הקובץ data/manifest.js</p>"; return; }
    S.manifest = m;
    document.title = m.siteTitle || "מערכת לימוד";
    $("#site-title").textContent = m.siteTitle || "מערכת לימוד";
    m.courses.forEach((c, idx) => S.courses.set(c.id, Object.assign({ color: idx }, c, { lessons: [] })));
    // טוענים לפי הסדר כדי שנושאים בלי מספר יקבלו מספור עקבי
    for (const c of m.courses) for (const f of c.files || []) await loadScript(f);
    S.courses.forEach((c) => c.lessons.sort((a, b) => a.number - b.number));
    for (const f of m.extra || []) await loadScript(f);

    window.addEventListener("hashchange", route);
    document.addEventListener("click", onClick);
    document.addEventListener("input", onInput);
    route();
  }

  /* ---------- כלים ---------- */
  const lessonKey = (l) => `${l.courseId}/${l.number}`;
  const lessonHref = (l, tab) => `#/c/${encodeURIComponent(l.courseId)}/l/${l.number}${tab ? "?tab=" + tab : ""}`;
  const courseHref = (c, sub) => `#/c/${encodeURIComponent(c.id)}${sub ? "/" + sub : ""}`;
  const qid = (l, i) => `${l.courseId}/${l.number}/${i}`;
  const plain = (s) => String(s || "").replace(/[#*`>=|_[\]]/g, " ").replace(/\s+/g, " ").trim();

  function shuffle(a) {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
    return r;
  }

  /* ---------- שיעורים (session): כל פריט יכול להשתייך לשיעור אחד או יותר ---------- */
  const SESSION_FIELDS = ["sections", "terms", "emphasized", "not_in_slides", "formulas", "questions"];
  function sessOf(item, topic) {
    let v = item && typeof item === "object" && "session" in item ? item.session : topic.session;
    if (v == null) return [];
    return (Array.isArray(v) ? v : [v]).map(Number).filter((n) => n > 0);
  }
  function courseSessions(c) {
    if (c._sessions) return c._sessions;
    const set = new Set();
    c.lessons.forEach((l) => SESSION_FIELDS.forEach((f) => (l[f] || []).forEach((x) => sessOf(x, l).forEach((n) => set.add(n)))));
    return (c._sessions = [...set].sort((a, b) => a - b));
  }
  function sessionEntries(c, n, field) {
    return c.lessons.flatMap((l) => (l[field] || []).map((x, i) => ({ item: x, lesson: l, i })).filter((e) => sessOf(e.item, l).includes(n)));
  }
  const sessionKey = (c, n) => `${c.id}/s/${n}`;
  const sessionHref = (c, n, tab) => `#/c/${encodeURIComponent(c.id)}/s/${n}${tab ? "?tab=" + tab : ""}`;
  const sessionTopics = (c, n) => c.lessons.filter((l) => SESSION_FIELDS.some((f) => (l[f] || []).some((x) => sessOf(x, l).includes(n))));
  const sessionMeta = (c, n) => Object.assign({}, c.sessions && c.sessions[n], c.sessionInfo && c.sessionInfo[n]);
  const sessChips = (c, item, topic) => sessOf(item, topic).map((n) => `<a class="chip sess" href="${sessionHref(c, n)}">שיעור ${n}</a>`).join(" ");

  function allOf(c, field) {
    return c.lessons.flatMap((l) => (l[field] || []).map((x, i) => ({ item: x, lesson: l, i })));
  }

  function courseProgress(c) {
    const L = learned();
    const ss = courseSessions(c);
    if (ss.length) {
      const done = ss.filter((n) => L[sessionKey(c, n)]).length;
      return { done, total: ss.length, pct: Math.round((done / ss.length) * 100), unit: "שיעורים" };
    }
    const done = c.lessons.filter((l) => L[lessonKey(l)]).length;
    return { done, total: c.lessons.length, pct: c.lessons.length ? Math.round((done / c.lessons.length) * 100) : 0, unit: "נושאים" };
  }

  function crumbs(parts) {
    return `<nav class="crumbs">${parts.map(([t, h]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`)).join('<span class="sep">‹</span>')}</nav>`;
  }

  function empty(msg) { return `<div class="empty">${msg}</div>`; }

  /* ---------- ניתוב ---------- */
  function route() {
    const h = location.hash.slice(1) || "/";
    const [path, qs] = h.split("?");
    const p = path.split("/").filter(Boolean).map(decodeURIComponent);
    const q = new URLSearchParams(qs || "");
    let html;

    if (!p.length) html = viewHome();
    else if (p[0] === "plan" && S.plan) html = viewPlan();
    else if (p[0] === "search") html = viewSearch(q.get("q") || "");
    else if (p[0] === "c" && S.courses.has(p[1])) {
      const c = S.courses.get(p[1]);
      const sub = p[2];
      if (!sub) html = viewCourse(c, q.get("view"));
      else if (sub === "s") {
        const n = Number(p[3]);
        html = courseSessions(c).includes(n) ? viewSession(c, n, normTab(q.get("tab"))) : viewNotFound();
      }
      else if (sub === "l") {
        const l = c.lessons.find((x) => String(x.number) === p[3]);
        html = l ? viewLesson(c, l, normTab(q.get("tab"))) : viewNotFound();
      } else if (sub === "pending") html = viewPending(c);
      else if (sub === "terms") html = viewTerms(c);
      else if (sub === "focus") html = viewFocus(c);
      else if (sub === "quiz") html = viewQuiz(c, q.get("mode") || "all", q.get("lesson"), q.get("s"));
      else if (sub === "cards") html = viewCards(c);
      else html = viewNotFound();
    } else html = viewNotFound();

    $("#main").innerHTML = html;
    renderSidebar();
    renderBell();
    const bp = $("#bell-panel"); if (bp) bp.hidden = true;
    document.body.classList.remove("sidebar-open");
    const openId = q.get("open");
    const target = openId && document.getElementById(openId);
    if (target) { if (target.tagName === "DETAILS") target.open = true; target.scrollIntoView({ block: "start" }); }
    else if (!q.get("tab")) window.scrollTo(0, 0);
    afterRender();
  }

  // שלוש לשוניות בלבד: ללמוד / מושגים / תרגול. שמות ישנים ממופים אליהן.
  function normTab(t) {
    if (t === "terms" || t === "formulas") return "terms";
    if (t === "quiz") return "quiz";
    return "learn";
  }
  const TAB_Q = { learn: "", terms: "terms", quiz: "quiz" };
  // חלקים מהמצגות שעוד לא נלמדו בכיתה (session: 0)
  function pendingSections(c) {
    if (!courseSessions(c).length) return [];
    return c.lessons.filter((l) => l.number !== 0).flatMap((l) => l.sections.map((x, i) => ({ item: x, lesson: l, i })).filter((e) => !sessOf(e.item, l).length));
  }
  // דפי מידע: נושאים שאף פריט בהם אינו מתויג בשיעור (גם לא "עוד לא נלמד")
  const infoTopics = (c) => c.lessons.filter((l) => l.session == null && !SESSION_FIELDS.some((f) => (l[f] || []).some((x) => x && typeof x === "object" && "session" in x)));

  /* ---------- סרגל צד ---------- */
  function renderSidebar() {
    const h = location.hash;
    const L = learned();
    let html = `<a class="side-home ${h === "" || h === "#/" ? "active" : ""}" href="#/">🏠 דף הבית</a>`;
    S.courses.forEach((c) => {
      const open = h.startsWith(`#/c/${encodeURIComponent(c.id)}`);
      html += `<div class="side-course ${open ? "open" : ""}">
        <a class="side-course-title c${c.color % 6}" href="${courseHref(c)}">${esc(c.name)}</a>`;
      if (open) {
        const ss = courseSessions(c);
        html += `<div class="side-links">
          <a class="${h.startsWith(courseHref(c, "terms")) || h.startsWith(courseHref(c, "cards")) ? "active" : ""}" href="${courseHref(c, "terms")}">📖 מילון מושגים</a>
          <a class="${h.startsWith(courseHref(c, "quiz")) ? "active" : ""}" href="${courseHref(c, "quiz")}">✍️ תרגול</a>
        </div>`;
        if (ss.length) {
          html += `<ol class="side-lessons">`;
          ss.forEach((n) => {
            const active = h.split("?")[0] === sessionHref(c, n);
            const m = sessionMeta(c, n);
            html += `<li><a class="${active ? "active" : ""}" href="${sessionHref(c, n)}">
              <span class="num">${n}</span><span class="t">${m.title ? esc(m.title) : "שיעור " + n}</span>${L[sessionKey(c, n)] ? '<span class="ok">✓</span>' : ""}</a></li>`;
          });
          html += `</ol>`;
        } else {
          html += `<ol class="side-lessons">`;
          c.lessons.forEach((l) => {
            const active = h.split("?")[0] === lessonHref(l).split("?")[0];
            html += `<li><a class="${active ? "active" : ""}" href="${lessonHref(l)}">
              <span class="num">${l.number}</span><span class="t">${esc(l.title)}</span>${L[lessonKey(l)] ? '<span class="ok">✓</span>' : ""}</a></li>`;
          });
          html += `</ol>`;
        }
      }
      html += `</div>`;
    });
    $("#sidebar").innerHTML = html;
  }

  /* ---------- דף הבית: הקורסים ---------- */
  function viewHome() {
    let cards = "";
    S.courses.forEach((c) => {
      const pr = courseProgress(c);
      const nTerms = allOf(c, "terms").length;
      const nQ = allOf(c, "questions").length;
      cards += `<a class="course-card c${c.color % 6}" href="${courseHref(c)}">
        <div class="cc-icon">${esc(c.icon || "📘")}</div>
        <h2>${esc(c.name)}</h2>
        ${c.lecturer ? `<div class="muted">${esc(c.lecturer)}</div>` : ""}
        <div class="cc-stats">${courseSessions(c).length ? `<span>${courseSessions(c).length} שיעורים</span>` : `<span>${c.lessons.length} נושאים</span>`}<span>${nTerms} מושגים</span><span>${nQ} שאלות</span></div>
        <div class="bar"><div style="width:${pr.pct}%"></div></div>
        <div class="muted small">${pr.done}/${pr.total} ${pr.unit} נלמדו</div>
      </a>`;
    });
    if (S.plan) return homeHtml();
    return `<section class="hero">
        <h1>${esc(S.manifest.siteTitle || "מערכת לימוד")}</h1>
        <p class="muted">${esc(S.manifest.subtitle || "בחר קורס כדי להתחיל ללמוד")}</p>
      </section>
      <div class="course-grid">${cards}</div>`;
  }

  /* ---------- לוח עדכונים ומשימות שבועיות ---------- */
  const DAY = 86400000;
  const pDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const fmtD = (d) => `${d.getDate()}.${d.getMonth() + 1}`;
  const MONTHS_HE = ["ינו׳", "פבר׳", "מרץ", "אפר׳", "מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳", "נוב׳", "דצמ׳"];
  const DAYS_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
  const daysTo = (s) => Math.round((pDate(s) - today0()) / DAY);
  const inWords = (n) => (n === 0 ? "היום" : n === 1 ? "מחר" : n === 2 ? "בעוד יומיים" : `בעוד ${n} ימים`);
  const weekRange = (w) => `${fmtD(pDate(w.start))} עד ${fmtD(new Date(pDate(w.start).getTime() + 6 * DAY + 3600000))}`;
  const tasksDone = () => store.get("tasks", {});
  function currentWeekIdx() {
    const ws = S.plan.weeks || [], t = today0();
    let idx = 0;
    ws.forEach((w, i) => { if (pDate(w.start) <= t) idx = i; });
    return idx;
  }
  const courseTag = (id) => { const c = S.courses.get(id); return c ? `<span class="tk-course c${c.color % 6}">${esc(c.name)}</span>` : ""; };
  function tasksHtml(w) {
    const D = tasksDone(), ts = w.tasks || [], days = S.plan.days || {};
    const row = (t) => `<li class="task ${D[t.id] ? "done" : ""}">
        <button class="tk-check" data-action="toggle-task" data-id="${esc(t.id)}" aria-pressed="${D[t.id] ? "true" : "false"}" aria-label="סימון המשימה כבוצעה">${D[t.id] ? "✓" : ""}</button>
        <div class="tk-body">${courseTag(t.course)}${t.opt ? `<span class="tk-opt">אם נשאר זמן</span>` : ""}<span class="tk-text">${esc(t.text)}</span>
          <div class="tk-meta">${t.min ? `<span class="muted small">כ-${t.min} דקות</span>` : ""}${t.href ? `<a class="tk-go" href="${t.href}">לפתוח ←</a>` : ""}</div></div>
      </li>`;
    const sum = (a) => a.reduce((x, t) => x + (t.min || 0), 0);
    let h = "";
    const keys = ["mon", "wed", "end"].filter((k) => ts.some((t) => (t.day || "end") === k));
    keys.forEach((k) => {
      const g = ts.filter((t) => (t.day || "end") === k);
      h += `<div class="tk-group"><b>${esc(days[k] || "")}</b><span class="muted small">כ-${sum(g)} דקות</span></div><ol class="tasks">${g.map(row).join("")}</ol>`;
    });
    if (w.note) h += `<p class="muted small tk-note">${esc(w.note)}</p>`;
    return h;
  }
  // כמה משימות נשארו פתוחות בשבועות שכבר עברו
  function backlog() {
    const ws = S.plan.weeks || [], cur = currentWeekIdx(), D = tasksDone();
    let n = 0;
    ws.slice(0, cur).forEach((w) => (w.tasks || []).forEach((t) => { if (!D[t.id] && !t.opt) n++; }));
    return n;
  }
  // מפת החזרה: שבועות מול קורסים
  function planMap() {
    const ws = (S.plan.weeks || []).filter((w) => (w.tasks || []).some((t) => t.lesson != null)), D = tasksDone(), cur = S.plan.weeks[currentWeekIdx()];
    const cs = []; S.courses.forEach((c) => cs.push(c));
    const cell = (w, c) => (w.tasks || []).filter((t) => t.course === c.id && typeof t.lesson === "number")
      .map((t) => `<span class="pm-l ${D[t.id] ? "done" : ""}">${t.lesson}</span>`).join("") || `<span class="muted">·</span>`;
    return `<div class="table-wrap"><table class="plan-map"><thead><tr><th>שבוע</th>${cs.map((c) => `<th class="c${c.color % 6}">${esc(c.name)}</th>`).join("")}</tr></thead>
      <tbody>${ws.map((w) => `<tr class="${w === cur ? "cur" : ""}"><td>${weekRange(w)}</td>${cs.map((c) => `<td>${cell(w, c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <p class="muted small">המספרים הם מספרי השיעורים. שיעור שסימנתם כבוצע נצבע בירוק.</p>`;
  }
  // אירוע עם טווח (בוחן שפתוח שבוע): date = נפתח, until = נסגר
  const evEnd = (d) => d.until || d.date;
  const evLive = (d) => !d.date || daysTo(evEnd(d)) >= 0;
  const evOpen = (d) => d.until && daysTo(d.date) <= 0 && daysTo(d.until) >= 0;
  const evWhen = (d) => (evOpen(d) ? `פתוח עד ${fmtD(pDate(d.until))}` : d.until ? `נפתח ${inWords(daysTo(d.date))}` : inWords(daysTo(d.date)));
  const evSort = (a, b) => (a.date || "9999").localeCompare(b.date || "9999");
  function datesHtml(type) {
    const ds = (S.plan.dates || []).filter((d) => evLive(d) && (!type || (d.type || "exam") === type)).sort(evSort);
    return ds.map((d) => {
      const c = S.courses.get(d.course), n = d.date ? daysTo(d.date) : null, dd = d.date && pDate(d.date);
      const dayLine = !dd ? "" : d.until
        ? `מיום ${DAYS_HE[dd.getDay()]}, ${fmtD(dd)}${d.time ? " ב-" + esc(d.time) : ""}, עד יום ${DAYS_HE[pDate(d.until).getDay()]}, ${fmtD(pDate(d.until))}${d.untilTime ? " ב-" + esc(d.untilTime) : ""}`
        : `יום ${DAYS_HE[dd.getDay()]}, ${fmtD(dd)}.${dd.getFullYear()}${d.time ? ", " + esc(d.time) : ""}`;
      const inner = `<div class="dt-when ${n != null && n <= 7 ? "soon" : ""}">${n == null ? "התאריך ייקבע" : evWhen(d)}</div>
        <b>${esc(d.kind)}: ${esc(c ? c.name : d.course)}</b>
        <div class="muted small">${dayLine}</div>
        ${d.note ? `<div class="muted small">${esc(d.note)}</div>` : ""}`;
      return d.href ? `<a class="date-card c${c ? c.color % 6 : 0}" href="${d.href}">${inner}</a>` : `<div class="date-card c${c ? c.color % 6 : 0}">${inner}</div>`;
    }).join("");
  }
  function updatesHtml(limit) {
    const us = (S.plan.updates || []).slice(0, limit || undefined);
    return `<ul class="updates">${us.map((u) => `<li><span class="up-date">${fmtD(pDate(u.date))}</span><span>${u.course ? courseTag(u.course) : ""}${esc(u.text)}${u.href ? ` <a href="${u.href}">לפתוח ←</a>` : ""}</span></li>`).join("")}</ul>`;
  }
  function datesListHtml() {
    const ds = (S.plan.dates || []).filter((d) => !d.date || daysTo(d.date) >= 0)
      .sort((x, y) => (x.date || "9999").localeCompare(y.date || "9999"));
    return `<ol class="tl">${ds.map((d) => {
      const c = S.courses.get(d.course), n = d.date ? daysTo(d.date) : null, dd = d.date && pDate(d.date);
      const inner = `<span class="tl-badge">${dd ? `<b>${dd.getDate()}</b><i>${MONTHS_HE[dd.getMonth()]}</i>` : `<b>?</b><i>ייקבע</i>`}</span>
        <span class="tl-body"><b>${esc(d.kind)} · ${esc(c ? c.name : d.course)}</b>
          <span class="muted small">${dd ? `יום ${DAYS_HE[dd.getDay()]}${d.time ? ", " + esc(d.time) : ""}` : esc(d.note || "")}</span></span>
        <span class="tl-in ${n != null && n <= 7 ? "soon" : ""}">${n == null ? "" : inWords(n)}</span>`;
      return `<li class="c${c ? c.color % 6 : 0}">${d.href ? `<a class="tl-row" href="${d.href}">${inner}</a>` : `<div class="tl-row">${inner}</div>`}</li>`;
    }).join("")}</ol>`;
  }
  function homeHtml() {
    const ws = S.plan.weeks || [], i = currentWeekIdx(), w = ws[i];
    const notYet = w && pDate(w.start) > today0();
    const ts = (w && w.tasks) || [], D = tasksDone(), nDone = ts.filter((t) => D[t.id]).length;
    const pct = ts.length ? Math.round((nDone / ts.length) * 100) : 0;
    const t = today0();
    const evKey = (d) => (evOpen(d) ? d.until : d.date);
    const next = (S.plan.dates || []).filter((d) => d.date && evLive(d)).sort((x, y) => evKey(x).localeCompare(evKey(y)))[0];
    const nc = next && S.courses.get(next.course), nd = next && Math.max(0, daysTo(evKey(next)));
    const R = 26, C = 2 * Math.PI * R;
    let tiles = "", totDone = 0, totAll = 0;
    S.courses.forEach((c) => {
      const pr = courseProgress(c);
      totDone += pr.done; totAll += pr.total;
      const ev = (S.plan.dates || []).filter((d) => d.course === c.id && d.date && evLive(d)).sort(evSort)[0];
      tiles += `<a class="ctile c${c.color % 6}" href="${courseHref(c)}">
        <span class="ctile-top"><span class="ctile-icon">${esc(c.icon || "📘")}</span><b>${esc(c.name)}</b></span>
        <span class="ctile-prog"><span class="bar"><span style="width:${pr.pct}%"></span></span><span class="muted small">${pr.done}/${pr.total} ${pr.unit}</span></span>
        ${ev ? `<span class="ctile-ev">${esc(ev.kind)} ${fmtD(pDate(ev.date))} · ${evWhen(ev)}</span>` : ""}</a>`;
    });
    return `<div class="ctiles">${tiles}</div>
      <section class="home-hero">
        <div class="hh-main">
          <div class="hh-day">תמונת מצב · יום ${DAYS_HE[t.getDay()]}, ${fmtD(t)}${w ? ` · שבוע ${i + 1} מתוך ${ws.length}` : ""}</div>
          <h1>${w ? esc(w.title) : esc(S.manifest.siteTitle || "")}</h1>
          ${w ? `<div class="hh-sub">${notYet ? "מתחיל ביום ראשון · " : ""}${weekRange(w)}</div>` : ""}
        </div>
        <div class="hh-side">
          ${next ? `<a class="hh-stat" ${next.href ? `href="${next.href}"` : ""}>
            <span class="hh-num">${nd}</span>
            <span class="hh-lbl">${evOpen(next) ? `${nd === 1 ? "יום" : "ימים"} עד שה${esc(next.kind)} נסגר` : `${nd === 1 ? "יום" : "ימים"} ל${esc(next.kind)}`}<br><b>${esc(nc ? nc.name : "")}</b></span></a>` : ""}
          ${ts.length ? `<div class="hh-stat">
            <svg class="ring" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true"><circle cx="32" cy="32" r="${R}" class="ring-bg"/><circle cx="32" cy="32" r="${R}" class="ring-fg" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct / 100)).toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle">${nDone}/${ts.length}</text></svg>
            <span class="hh-lbl">משימות<br><b>בוצעו השבוע</b></span></div>` : ""}
          <div class="hh-stat"><span class="hh-num">${totDone}<small>/${totAll}</small></span>
            <span class="hh-lbl">שיעורים<br><b>סימנתי כנלמדו</b></span></div>
        </div>
      </section>
      ${w ? `<div class="board-box home-tasks" id="week">
        <div class="board-top"><h2>המשימות שלי השבוע</h2>${ts.length ? `<span class="tk-count">${nDone}/${ts.length} בוצעו</span>` : ""}</div>
        ${tasksHtml(w) || `<p class="muted small">המשימות ייקבעו בתחילת השבוע.</p>`}
        ${backlog() ? `<div class="tk-backlog">נשארו לכם ${backlog()} משימות משבועות קודמים. <a href="#/plan">להשלים לפי הסדר ←</a></div>` : ""}
        <div class="board-foot"><a href="#/plan">התוכנית המלאה, מפת החזרה והתאריכים ←</a></div>
      </div>` : ""}`;
  }
  /* ---------- פעמון העדכונים ---------- */
  function renderBell() {
    const btn = $("#bell-btn"), panel = $("#bell-panel");
    if (!btn || !S.plan) { if (btn) btn.hidden = true; return; }
    const us = S.plan.updates || [], seen = store.get("updSeen", 0);
    const n = Math.max(0, us.length - seen);
    btn.hidden = false;
    btn.innerHTML = `🔔${n ? `<span class="bell-badge">${n}</span>` : ""}`;
    panel.innerHTML = `<div class="bell-head"><b>עדכונים</b><a href="#/plan" data-action="close-bell">לכל העדכונים ←</a></div>${updatesHtml(6)}`;
  }
  function viewPlan() {
    const ws = S.plan.weeks || [], cur = currentWeekIdx();
    return `${crumbs([["דף הבית", "#/"], ["התוכנית המלאה"]])}
      <header class="page-head"><div><h1>התוכנית עד המבחנים</h1>
        ${S.plan.budget ? `<p class="muted">${esc(S.plan.budget)}</p>` : ""}</div></header>
      <h2 class="board-h">בחנים (במהלך הסמסטר)</h2>
      ${S.plan.quizNote ? `<p class="muted small">${esc(S.plan.quizNote)}</p>` : ""}
      <div class="dates-row">${datesHtml("quiz")}</div>
      <h2 class="board-h">מבחנים (סוף הסמסטר, מועד א')</h2>
      ${S.plan.examNote ? `<p class="muted small">${esc(S.plan.examNote)}</p>` : ""}
      <div class="dates-row">${datesHtml("exam")}</div>
      <h2 class="board-h">מפת החזרה: איזה שיעור בכל שבוע</h2><div class="board-box">${planMap()}</div>
      <h2 class="board-h">שבוע אחרי שבוע</h2>
      ${ws.map((w, i) => `<details class="sum-section fold plan-week" ${i === cur ? "open" : ""}>
        <summary><span class="pw-range">${weekRange(w)}</span> ${esc(w.title)}${i === cur ? ` <span class="chip on">השבוע</span>` : i < cur ? ` <span class="chip">עבר</span>` : ""}</summary>
        <div class="fold-body">${tasksHtml(w) || `<p class="muted small">המשימות ייקבעו בתחילת השבוע.</p>`}</div></details>`).join("")}
      <h2 class="board-h">כל העדכונים</h2><div class="board-box">${updatesHtml()}</div>`;
  }

  /* ---------- דף קורס ---------- */
  function viewCourse(c) {
    const pr = courseProgress(c);
    const ss = courseSessions(c);
    const L = learned();
    const topicCard = (l) => `<a class="lesson-card ${L[lessonKey(l)] ? "done" : ""}" href="${lessonHref(l)}">
        <div class="lc-num">${l.number}</div>
        <div class="lc-body">
          <h3>${esc(l.title)}</h3>
          <div class="chips">
            ${l.status === "in_progress" ? `<span class="chip prog">🚧 עוד לא הושלם</span>` : ""}
            <span class="chip">${l.terms.length} מושגים</span>
            <span class="chip">${l.questions.length} שאלות</span>
          </div>
        </div>
        ${L[lessonKey(l)] ? '<div class="lc-ok">✓</div>' : ""}
      </a>`;
    const sessionCard = (n) => {
      const tps = sessionTopics(c, n), m = sessionMeta(c, n);
      const nT = sessionEntries(c, n, "terms").length, nQ = sessionEntries(c, n, "questions").length;
      return `<a class="lesson-card ${L[sessionKey(c, n)] ? "done" : ""}" href="${sessionHref(c, n)}">
        <div class="lc-num">${n}</div>
        <div class="lc-body">
          <h3>${m.title ? esc(m.title) : "שיעור " + n}</h3>
          <p class="muted small">שיעור ${n}${m.date ? " · " + esc(m.date) : ""} · ${nT} מושגים · ${nQ} שאלות</p>
        </div>
        ${L[sessionKey(c, n)] ? '<div class="lc-ok">✓</div>' : ""}
      </a>`;
    };
    let head = `${crumbs([["דף הבית", "#/"], [c.name]])}
      <header class="page-head c${c.color % 6}">
        <div><h1>${esc(c.icon || "📘")} ${esc(c.name)}</h1>
        ${c.lecturer ? `<div class="muted">${esc(c.lecturer)}</div>` : ""}</div>
        <div class="progress-box"><div class="bar"><div style="width:${pr.pct}%"></div></div><span class="small muted">${pr.done}/${pr.total} ${pr.unit} נלמדו</span></div>
      </header>
      <div class="tools-grid two">
        <a href="${courseHref(c, "terms")}" class="tool"><b>📖 מילון מושגים</b><span>${allOf(c, "terms").length} מושגים, עם כרטיסיות לשינון</span></a>
        <a href="${courseHref(c, "quiz")}" class="tool"><b>✍️ תרגול</b><span>${allOf(c, "questions").length} שאלות, לפי שיעור או הכול</span></a>
      </div>`;
    const intro = ((c.sessionInfo || {})[0] || {}).simple;
    const headBase = head;
    head = headBase + (intro ? simpleBox(intro, "💡 בפשטות: על מה הקורס הזה, ומה למדנו עד עכשיו") : "");
    if (!c.lessons.length) return head + empty("עדיין אין חומר בקורס הזה.");
    if (!ss.length) return head + `<h2>נושאי הקורס</h2><div class="lesson-list">${c.lessons.map(topicCard).join("")}</div>`;

    const info = infoTopics(c), pend = pendingSections(c);
    const topics = c.lessons.filter((l) => !info.includes(l));
    return head + `
      <h2>השיעורים</h2>
      <div class="lesson-list">${ss.map(sessionCard).join("")}</div>
      <h2 class="more-h">עוד בקורס</h2>
      <div class="more-list">
        ${info.map((l) => `<a class="more-row" href="${lessonHref(l)}"><b>ℹ️ ${esc(l.title)}</b><span>מבנה הקורס, מטלות ומבחן</span></a>`).join("")}
        <details class="more-row">
          <summary><b>🗂 חזרה לפי נושאים</b><span>כל נושא ברצף אחד, גם אם נלמד בכמה שיעורים. מתאים לחזרה לפני מבחן</span></summary>
          <ol class="topic-index">${topics.map((l) => `<li><a href="${lessonHref(l)}">${esc(l.title)}</a>${l.lessons ? ` <span class="muted small">${esc(l.lessons)}</span>` : ""}</li>`).join("")}</ol>
        </details>
        ${pend.length ? `<a class="more-row" href="${courseHref(c, "pending")}"><b>🕓 חומר מהמצגות שעוד לא נלמד</b><span>${pend.length} חלקים שעוד לא נלמדו בכיתה. הם ייכנסו לשיעורים כשיילמדו</span></a>` : ""}
      </div>`;
  }

  /* ---------- חומר שעוד לא נלמד ---------- */
  function viewPending(c) {
    const pend = pendingSections(c);
    const groups = c.lessons.map((l) => [l, pend.filter((e) => e.lesson === l)]).filter(([, a]) => a.length);
    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], ["עוד לא נלמד"]])}
      <h1>🕓 חומר מהמצגות שעוד לא נלמד</h1>
      <p class="muted">החלקים האלה מופיעים במצגות של הקורס, אבל עוד לא נלמדו בכיתה. מופיע כאן רק מה שכתוב בשקפים. כשיילמדו, הם יעברו לשיעור המתאים עם ההסברים מהכיתה.</p>
      ${groups.map(([l, a]) => `<div class="topic-divider"><span>נושא</span><a href="${lessonHref(l)}">${esc(l.title)}</a></div>
        ${a.map((e) => sectionHtml(l, e.item, `sec-${l.number}-${e.i}`, "", false)).join("")}`).join("") || empty("אין כרגע חומר שעוד לא נלמד.")}`;
  }

  /* ---------- שלוש הלשוניות (משותף לדף שיעור ולדף נושא) ---------- */
  function tabsBar(hrefOf, tab, nTerms, nQ) {
    const tabs = [["learn", "📄 ללמוד"], ["terms", `📖 מושגים (${nTerms})`], ["quiz", `✍️ תרגול (${nQ})`]];
    return `<div class="tabs three">${tabs.map(([k, t]) => `<a href="${hrefOf(TAB_Q[k])}" class="${tab === k ? "on" : ""}">${t}</a>`).join("")}</div>`;
  }
  function formulasHtml(forms) {
    if (!forms.length) return "";
    return `<details class="fold-block" open><summary>∑ נוסחאות, מודלים ורשימות לזכור (${forms.length})</summary>
      <div class="formula-list">${forms.map((f) => `<div class="formula">
        <h3>${esc(f.name)}</h3><pre class="f">${esc(f.formula)}</pre>${f.explanation ? md(f.explanation, { headingBase: 4 }) : ""}</div>`).join("")}</div></details>`;
  }
  function focusFold(emph, nis) {
    if (!emph.length && !nis.length) return "";
    return `<details class="fold-block focus-fold"><summary>⚠️ מה המרצה הדגיש בחלק הזה (${emph.length + nis.length})</summary>
      <div class="focus-list">${emph.map((e) => focusItem(e)).join("")}${nis.map((e) => focusItem(e, "lecture")).join("")}</div></details>`;
  }
  // חלק בסיכום. foldable=true: נפתח בלחיצה. false: פתוח תמיד.
  function sectionHtml(l, s, id, extraChips, foldable) {
    const chips = `${s.slides ? (/^\d/.test(s.slides) ? `<span class="chip">שקפים <bdi dir="ltr">${esc(s.slides)}</bdi></span>` : `<span class="chip">${esc(s.slides)}</span>`) : ""}${extraChips ? " " + extraChips : ""}`;
    const inner = `${md(s.content, { headingBase: 3 })}
        ${(s.lecture_only || []).length ? `<div class="callout lecture"><b>📌 ${esc(s.notes_title || l.notes_title || "נאמר בהרצאה ולא מופיע בשקפים")}</b><ul>${s.lecture_only.map((x) => `<li>${il(x)}</li>`).join("")}</ul></div>` : ""}`;
    if (foldable) return `<details class="sum-section fold" id="${id}"><summary><span class="st">${esc(s.title)}</span> ${chips}</summary>${inner}</details>`;
    return `<section class="sum-section" id="${id}"><h2>${esc(s.title)} ${chips}</h2>${inner}</section>`;
  }
  const foldBar = (n) => n > 1 ? `<div class="fold-bar"><span class="muted small">${n} חלקים. לחיצה על חלק פותחת אותו.</span>
      <button class="btn small ghost" data-action="fold-all" data-open="1">פתח הכול</button>
      <button class="btn small ghost" data-action="fold-all" data-open="0">סגור הכול</button></div>` : "";

  /* ---------- דף נושא (חזרה לפי נושאים) ---------- */
  function viewLesson(c, l, tab) {
    const L = learned();
    const ss = courseSessions(c);
    const isDone = !!L[lessonKey(l)];
    const idx = c.lessons.indexOf(l);
    const prev = c.lessons[idx - 1], next = c.lessons[idx + 1];
    const ent = (f) => (l[f] || []).map((x, i) => ({ item: x, lesson: l, i }));

    let body = "";
    if (tab === "terms") body = formulasHtml(l.formulas) + termsList(ent("terms"), false);
    else if (tab === "quiz") body = quizBlock(ent("questions"), false);
    else {
      if (l.overview) body += `<div class="overview"><h2>בקצרה</h2>${md(l.overview, { headingBase: 3 })}</div>`;
      body += foldBar(l.sections.length);
      body += l.sections.map((s, i) => sectionHtml(l, s, `sec-${i}`, ss.length ? (sessOf(s, l).length ? sessChips(c, s, l) : (l.number !== 0 ? `<span class="chip prog">עוד לא נלמד</span>` : "")) : "", l.sections.length > 1)).join("");
      body += focusFold(l.emphasized, l.not_in_slides);
      if (!l.sections.length && !l.overview) body += empty("אין עדיין סיכום לנושא הזה.");
    }

    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], [l.title]])}
      <header class="lesson-head">
        <div>
          <div class="muted small">${ss.length ? (l.number === 0 ? "מידע" : "נושא לחזרה") : "נושא " + l.number}${l.lessons ? " · " + esc(l.lessons) : ""}</div>
          <h1>${esc(l.title)}</h1>
          ${l.status === "in_progress" ? `<span class="chip prog">🚧 הנושא עוד לא הושלם</span>` : ""}
        </div>
        ${ss.length ? "" : `<button class="btn ${isDone ? "btn-done" : ""}" data-action="toggle-learned" data-key="${esc(lessonKey(l))}">${isDone ? "✓ נלמד" : "סמן כנלמד"}</button>`}
      </header>
      ${l.terms.length || l.questions.length ? tabsBar((k) => lessonHref(l, k), tab, l.terms.length, l.questions.length) : ""}
      <div class="tab-body">${body}</div>
      ${ss.length ? `<div class="pager"><a class="btn ghost" href="${courseHref(c)}">→ חזרה לשיעורים</a><span></span></div>` : `<div class="pager">
        ${prev ? `<a class="btn ghost" href="${lessonHref(prev)}">→ ${esc(prev.title)}</a>` : "<span></span>"}
        ${next ? `<a class="btn ghost" href="${lessonHref(next)}">${esc(next.title)} ←</a>` : "<span></span>"}
      </div>`}`;
  }

  /* ---------- דף שיעור: תמצית למעלה, והסיכום המלא נפתח בלחיצה ---------- */
  function viewSession(c, n, tab) {
    const L = learned();
    const key = sessionKey(c, n), isDone = !!L[key], m = sessionMeta(c, n);
    const E = (f) => sessionEntries(c, n, f);
    const secs = E("sections"), terms = E("terms"), emph = E("emphasized"), nis = E("not_in_slides"), forms = E("formulas"), qs = E("questions");
    const ss = courseSessions(c), idx = ss.indexOf(n), prev = ss[idx - 1], next = ss[idx + 1];
    const byTopic = (entries) => c.lessons.map((l) => [l, entries.filter((e) => e.lesson === l)]).filter(([, a]) => a.length);

    let body = "";
    if (tab === "terms") body = formulasHtml(forms.map((e) => e.item)) + termsList(terms, false);
    else if (tab === "quiz") body = quizBlock(qs, false);
    else {
      if (m.simple) body += simpleBox(m.simple, "💡 קודם כול, בפשטות: על מה השיעור הזה");
      if (m.digest) body += `<div class="digest">
          <div class="digest-label">⭐ התמצית: מה חייבים לדעת מהשיעור</div>
          ${md(m.digest, { headingBase: 2 })}
        </div>`;
      const groups = byTopic(secs);
      if (groups.length) {
        body += `<h2 class="full-h">הסיכום המלא</h2>${foldBar(secs.length)}`;
        body += groups.map(([l, a]) => `${groups.length > 1 ? `<div class="topic-divider" id="tp-${l.number}">${esc(l.title)}</div>` : ""}
          ${a.map((e) => sectionHtml(l, e.item, `sec-${l.number}-${e.i}`, sessOf(e.item, l).length > 1 ? `<span class="chip">גם בשיעור ${sessOf(e.item, l).filter((x) => x !== n).join(", ")}</span>` : "", true)).join("")}
          ${focusFold(emph.filter((e) => e.lesson === l).map((e) => e.item), nis.filter((e) => e.lesson === l).map((e) => e.item))}`).join("");
      } else if (!m.digest) body = empty("אין עדיין סיכום לשיעור הזה.");
      body += `<div class="digest-next"><a class="btn" href="${sessionHref(c, n, "quiz")}">✍️ לתרגול של השיעור (${qs.length} שאלות)</a></div>`;
    }

    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], [`שיעור ${n}`]])}
      <header class="lesson-head">
        <div>
          <div class="muted small">שיעור ${n}${m.date ? " · " + esc(m.date) : ""}</div>
          <h1>${m.title ? esc(m.title) : "שיעור " + n}</h1>
        </div>
        <button class="btn ${isDone ? "btn-done" : ""}" data-action="toggle-learned" data-key="${esc(key)}">${isDone ? "✓ נלמד" : "סמן כנלמד"}</button>
      </header>
      ${tabsBar((k) => sessionHref(c, n, k), tab, terms.length, qs.length)}
      <div class="tab-body">${body}</div>
      <div class="pager">
        ${prev ? `<a class="btn ghost" href="${sessionHref(c, prev)}">→ שיעור ${prev}</a>` : "<span></span>"}
        ${next ? `<a class="btn ghost" href="${sessionHref(c, next)}">שיעור ${next} ←</a>` : "<span></span>"}
      </div>`;
  }

  function focusBlock(l) {
    let h = "";
    if (l.emphasized.length) {
      h += `<h2>⚠️ המרצה הדגיש</h2><div class="focus-list">${l.emphasized.map((e) => focusItem(e)).join("")}</div>`;
    }
    if (l.not_in_slides.length) {
      h += `<h2>📌 נאמר בהרצאה ולא מופיע בשקפים</h2><div class="focus-list">${l.not_in_slides.map((e) => focusItem(e, "lecture")).join("")}</div>`;
    }
    return h || empty("אין נקודות מודגשות בנושא הזה.");
  }

  function focusItem(e, cls, lesson) {
    const o = typeof e === "string" ? { text: e } : e;
    return `<div class="focus-item ${cls || ""}">
      <div>${il(o.text)}</div>
      <div class="fi-meta">${o.time ? `<span class="ts">${/\d\d:\d\d/.test(o.time) ? "⏱" : "📄"} ${esc(o.time)}</span>` : ""}
      ${lesson ? `<a class="chip" href="${lessonHref(lesson)}">${esc(lesson.title)}</a>` : ""}</div>
    </div>`;
  }

  function formulasBlock(l) {
    return `<div class="formula-list">${l.formulas.map((f) => `<div class="formula">
        <h3>${esc(f.name)}</h3><pre class="f">${esc(f.formula)}</pre>${f.explanation ? md(f.explanation, { headingBase: 4 }) : ""}
      </div>`).join("")}</div>`;
  }

  // מאיפה הפריט: שיעור (אם יש), אחרת הנושא
  function originChip(lesson, item) {
    const c = S.courses.get(lesson.courseId);
    const sc = sessChips(c, item, lesson);
    return sc || `<a class="chip" href="${lessonHref(lesson)}">${esc(lesson.title)}</a>`;
  }

  /* ---------- מושגים ---------- */
  function termsList(entries, withLesson) {
    if (!entries.length) return empty("אין מושגים.");
    return `<input class="filter" data-filter=".term" type="search" placeholder="סינון מושגים…">
      <div class="term-list">${entries.map(({ item: t, lesson }) => `
        <article class="term" data-text="${esc((t.term + " " + plain(t.definition)).toLowerCase())}">
          <h3>${esc(t.term)}${t.english ? ` <span class="en">${esc(t.english)}</span>` : ""}</h3>
          ${md(t.definition, { headingBase: 4 })}
          ${t.example ? `<div class="example"><b>דוגמה:</b> ${il(t.example)}</div>` : ""}
          ${withLesson ? originChip(lesson, t) : ""}
        </article>`).join("")}</div>`;
  }

  function viewTerms(c) {
    const entries = allOf(c, "terms").sort((a, b) => a.item.term.localeCompare(b.item.term, "he"));
    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], ["מילון מושגים"]])}
      <h1>📖 מילון מושגים · ${esc(c.name)}</h1>
      <p class="muted">${entries.length} מושגים מכל הקורס, בסדר אלפביתי. <a class="btn small ghost" href="${courseHref(c, "cards")}">🃏 לשינון בכרטיסיות</a></p>
      ${termsList(entries, true)}`;
  }

  /* ---------- המרצה הדגיש ---------- */
  function viewFocus(c) {
    const lessons = c.lessons.filter((l) => l.emphasized.length || l.not_in_slides.length);
    const body = lessons.map((l) => `<section class="focus-group">
        <h2><a href="${lessonHref(l)}">נושא ${l.number}: ${esc(l.title)}</a></h2>
        <div class="focus-list">
          ${l.emphasized.map((e) => focusItem(e)).join("")}
          ${l.not_in_slides.map((e) => focusItem(e, "lecture")).join("")}
        </div></section>`).join("");
    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], ["המרצה הדגיש"]])}
      <h1>⚠️ המרצה הדגיש · ${esc(c.name)}</h1>
      <p class="muted">כל מה שהמרצה ציין כחשוב או כ"יופיע במבחן" (כתום), ודברים שנאמרו בהרצאה ולא מופיעים בשקפים (כחול).</p>
      ${body || empty("עדיין אין נקודות מודגשות.")}`;
  }

  /* ---------- תרגול ---------- */
  function quizBlock(entries, withLesson) {
    if (!entries.length) return empty("אין עדיין שאלות תרגול.");
    return `<div class="quiz" data-total="${entries.filter((e) => e.item.type !== "open").length}">
      <div class="quiz-score">ציון: <b class="sc-ok">0</b> נכונות · <b class="sc-bad">0</b> שגויות</div>
      ${entries.map(({ item: q, lesson, i }, n) => {
        const id = qid(lesson, i);
        const head = `<div class="q-head"><span class="q-n">${n + 1}</span><div class="q-text">${il(q.q)}</div></div>
          ${withLesson ? originChip(lesson, q) : ""}`;
        if (q.type === "open" || !q.options) {
          return `<div class="question open" data-id="${esc(id)}">${head}
            <button class="btn ghost" data-action="reveal">הצג תשובה</button>
            <div class="answer hidden">${md(q.answer, { headingBase: 4 })}
              <div class="self"><span class="muted small">איך הלך?</span>
              <button class="btn small" data-action="self" data-ok="1">✓ ידעתי</button>
              <button class="btn small ghost" data-action="self" data-ok="0">✗ לא ידעתי</button></div>
            </div></div>`;
        }
        // סדר התשובות מעורבב בכל טעינה, כדי שמיקום התשובה הנכונה לא ייזכר. "אף אחת" / "כל התשובות" נשארות בסוף.
        const pinned = (o) => /^(אף אחת|אף תשובה|כל התשובות|כל הנ"ל)/.test(String(o).trim());
        const idx = q.options.map((_, k) => k);
        const order = shuffle(idx.filter((k) => !pinned(q.options[k]))).concat(idx.filter((k) => pinned(q.options[k])));
        return `<div class="question mc" data-id="${esc(id)}" data-answer="${order.indexOf(Number(q.answer))}">${head}
          <div class="options">${order.map((k, pos) => `<button class="opt" data-action="answer" data-i="${pos}">${il(q.options[k])}</button>`).join("")}</div>
          <div class="explain hidden">${q.explanation ? md(q.explanation, { headingBase: 4 }) : ""}</div>
        </div>`;
      }).join("")}</div>`;
  }

  function viewQuiz(c, mode, lessonNum, sessParam) {
    const ss = courseSessions(c);
    const sel = String(sessParam || "").split(",").map(Number).filter((n) => ss.includes(n));
    const inSel = (e) => !sel.length || sessOf(e.item, e.lesson).some((n) => sel.includes(n));
    const M = mistakes();
    const base = allOf(c, "questions").filter((e) => (!lessonNum || String(e.lesson.number) === lessonNum) && inSel(e));
    let entries = mode === "mistakes" ? base.filter((e) => M[qid(e.lesson, e.i)]) : base;
    entries = shuffle(entries);
    const nMist = base.filter((e) => M[qid(e.lesson, e.i)]).length;
    const href = (md2, list) => {
      const p = [];
      if (md2 === "mistakes") p.push("mode=mistakes");
      if (list.length) p.push("s=" + list.join(","));
      return courseHref(c, "quiz") + (p.length ? "?" + p.join("&") : "");
    };
    const toggle = (n) => (sel.includes(n) ? sel.filter((x) => x !== n) : sel.concat(n).sort((a, b) => a - b));
    const upTo = (n) => ss.filter((x) => x <= n);
    const sessBar = ss.length ? `<div class="sess-filter">
        <span class="muted small">שיעורים:</span>
        <a class="chip ${!sel.length ? "on" : ""}" href="${href(mode, [])}">הכול</a>
        ${ss.map((n) => `<a class="chip ${sel.includes(n) ? "on" : ""}" href="${href(mode, toggle(n))}">שיעור ${n}</a>`).join("")}
        ${ss.length > 2 ? `<span class="muted small">| מהיר:</span>${ss.slice(1).map((n) => `<a class="chip ghost" href="${href(mode, upTo(n))}">עד שיעור ${n}</a>`).join("")}` : ""}
      </div>` : "";
    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], ["תרגול"]])}
      <h1>✍️ תרגול · ${esc(c.name)}</h1>
      <div class="seg">
        <a href="${href("all", sel)}" class="${mode !== "mistakes" ? "on" : ""}">כל השאלות (מעורבב)</a>
        <a href="${href("mistakes", sel)}" class="${mode === "mistakes" ? "on" : ""}">רק שאלות שטעיתי בהן (${nMist})</a>
      </div>
      ${sessBar}
      <p class="muted small">${sel.length ? `מוצגות ${entries.length} שאלות מ${sel.length === 1 ? "שיעור " + sel[0] : "שיעורים " + sel.join(", ")}. לחיצה על שיעור מוסיפה או מסירה אותו.` : `מוצגות ${entries.length} שאלות. אפשר לבחור שיעור אחד או כמה.`} שאלה שטעית בה נשמרת לתרגול חוזר, ויוצאת מהרשימה כשתענה עליה נכון.</p>
      ${!entries.length ? empty(mode === "mistakes" ? "אין שאלות שטעית בהן 🎉" : "אין שאלות בשיעורים שנבחרו.") : quizBlock(entries, true)}`;
  }

  /* ---------- כרטיסיות ---------- */
  let deck = [], deckPos = 0;
  function viewCards(c) {
    deck = shuffle(allOf(c, "terms"));
    deckPos = 0;
    return `${crumbs([["דף הבית", "#/"], [c.name, courseHref(c)], ["כרטיסיות"]])}
      <h1>🃏 כרטיסיות · ${esc(c.name)}</h1>
      ${deck.length ? `<p class="muted">לחץ על הכרטיס כדי לראות את ההגדרה.</p>
      <div class="card-stage"><div class="flash" data-action="flip"></div></div>
      <div class="card-nav">
        <button class="btn ghost" data-action="card" data-d="-1">→ הקודם</button>
        <span class="card-pos"></span>
        <button class="btn ghost" data-action="card" data-d="1">הבא ←</button>
      </div>` : empty("אין עדיין מושגים.")}`;
  }
  function drawCard() {
    const el = $(".flash");
    if (!el || !deck.length) return;
    const { item: t, lesson } = deck[deckPos];
    el.classList.remove("flipped");
    el.innerHTML = `<div class="front"><h2>${esc(t.term)}</h2>${t.english ? `<div class="en">${esc(t.english)}</div>` : ""}<span class="muted small">נושא ${lesson.number}</span></div>
      <div class="back">${md(t.definition, { headingBase: 4 })}${t.example ? `<div class="example"><b>דוגמה:</b> ${il(t.example)}</div>` : ""}</div>`;
    $(".card-pos").textContent = `${deckPos + 1} / ${deck.length}`;
  }

  /* ---------- חיפוש ---------- */
  function viewSearch(query) {
    const inp = $("#global-search");
    if (inp && document.activeElement !== inp) inp.value = query;
    const qn = query.trim().toLowerCase();
    if (qn.length < 2) return `<h1>חיפוש</h1>${empty("הקלד לפחות 2 תווים בתיבת החיפוש למעלה.")}`;

    const hits = [];
    const snip = (text) => {
      const t = plain(text), k = t.toLowerCase().indexOf(qn);
      if (k < 0) return null;
      const s = Math.max(0, k - 60), e = Math.min(t.length, k + qn.length + 80);
      const piece = (s ? "…" : "") + t.slice(s, e) + (e < t.length ? "…" : "");
      return esc(piece).replace(new RegExp(esc(query.trim()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`);
    };
    S.courses.forEach((c) => c.lessons.forEach((l) => {
      // קישור לשיעור שבו הפריט נלמד (ואם אין, לדף הנושא). open=... פותח את החלק המתאים.
      const to = (item, tab, openId) => {
        const n = sessOf(item, l)[0];
        const base = n ? sessionHref(c, n, tab) : lessonHref(l, tab);
        const where2 = n ? `שיעור ${n}` : l.title;
        return { href: base + (openId ? (base.includes("?") ? "&" : "?") + "open=" + (n ? `sec-${l.number}-${openId.i}` : `sec-${openId.i}`) : ""), where2 };
      };
      const where = (kind, text, t, title) => { const s = snip(text); if (s) hits.push({ c, l, kind, s, href: t.href, where2: t.where2, title }); };
      l.terms.forEach((t) => where("מושג", t.term + " — " + t.definition, to(t, "terms"), t.term));
      l.sections.forEach((s, i) => where("סיכום", s.title + " — " + s.content + " " + (s.lecture_only || []).join(" "), to(s, "", { i }), s.title));
      l.emphasized.concat(l.not_in_slides).forEach((e) => where("חשוב למבחן", typeof e === "string" ? e : e.text, to(e, ""), "נקודה שהמרצה הדגיש"));
      l.questions.forEach((q) => where("שאלה", q.q, to(q, "quiz"), "שאלת תרגול"));
    }));
    const order = { "מושג": 0, "נושא": 1, "חשוב למבחן": 2, "סיכום": 3, "שאלה": 4 };
    hits.sort((a, b) => order[a.kind] - order[b.kind]);

    return `<h1>תוצאות עבור "${esc(query)}"</h1><p class="muted">${hits.length} תוצאות</p>
      <div class="results">${hits.slice(0, 200).map((h) => `<a class="result" href="${h.href}">
        <div class="r-meta"><span class="chip">${h.kind}</span><span class="muted small">${esc(h.c.name)} · ${esc(h.where2)}</span></div>
        <div class="r-title">${esc(h.title)}</div><div class="r-snip">${h.s}</div></a>`).join("") || empty("לא נמצאו תוצאות.")}</div>`;
  }

  function viewNotFound() { return `<h1>העמוד לא נמצא</h1><p><a href="#/">חזרה לדף הבית</a></p>`; }

  /* ---------- אירועים ---------- */
  function afterRender() { if ($(".flash")) drawCard(); }

  function updateScore(quiz) {
    quiz.querySelector(".sc-ok").textContent = quiz.querySelectorAll(".question.correct").length;
    quiz.querySelector(".sc-bad").textContent = quiz.querySelectorAll(".question.wrong").length;
  }

  function recordMistake(id, wrong) {
    const M = mistakes();
    if (wrong) M[id] = true; else delete M[id];
    store.set("mistakes", M);
  }

  function onClick(e) {
    const el = e.target.closest("[data-action]");
    const bp0 = $("#bell-panel");
    if (bp0 && !bp0.hidden && !e.target.closest("#bell-panel") && !(el && el.dataset.action === "toggle-bell")) bp0.hidden = true;
    if (!el) return;
    const a = el.dataset.action;

    if (a === "toggle-theme") {
      const cur = document.documentElement.dataset.theme ||
        (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      const nxt = cur === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = nxt;
      store.set("theme", nxt);
    } else if (a === "toggle-sidebar") {
      if (matchMedia("(max-width: 860px)").matches) document.body.classList.toggle("sidebar-open");
      else {
        const off = !document.documentElement.classList.contains("nav-closed");
        document.documentElement.classList.toggle("nav-closed", off);
        store.set("navClosed", off);
      }
    } else if (a === "toggle-learned") {
      const L = learned();
      if (L[el.dataset.key]) delete L[el.dataset.key]; else L[el.dataset.key] = true;
      store.set("learned", L);
      route();
    } else if (a === "toggle-bell") {
      const bp = $("#bell-panel");
      bp.hidden = !bp.hidden;
      if (!bp.hidden) { store.set("updSeen", (S.plan.updates || []).length); const bd = $(".bell-badge"); if (bd) bd.remove(); }
    } else if (a === "close-bell") {
      $("#bell-panel").hidden = true;
    } else if (a === "toggle-task") {
      const D = tasksDone();
      if (D[el.dataset.id]) delete D[el.dataset.id]; else D[el.dataset.id] = true;
      store.set("tasks", D);
      const y = window.scrollY, openW = Array.from(document.querySelectorAll("#main details.plan-week")).map((d) => d.open);
      route();
      document.querySelectorAll("#main details.plan-week").forEach((d, k) => { d.open = openW[k]; });
      window.scrollTo(0, y);
    } else if (a === "fold-all") {
      const open = el.dataset.open === "1";
      document.querySelectorAll("#main details.fold, #main details.focus-fold").forEach((d) => { d.open = open; });
    } else if (a === "scroll-to") {
      e.preventDefault();
      const t = document.getElementById(el.dataset.target);
      if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (a === "answer") {
      const q = el.closest(".question");
      if (q.classList.contains("answered")) return;
      const ok = Number(el.dataset.i) === Number(q.dataset.answer);
      q.classList.add("answered", ok ? "correct" : "wrong");
      q.querySelectorAll(".opt").forEach((o, k) => {
        if (k === Number(q.dataset.answer)) o.classList.add("right");
        o.disabled = true;
      });
      if (!ok) el.classList.add("picked-wrong");
      q.querySelector(".explain").classList.remove("hidden");
      recordMistake(q.dataset.id, !ok);
      updateScore(q.closest(".quiz"));
    } else if (a === "reveal") {
      el.nextElementSibling.classList.remove("hidden");
      el.remove();
    } else if (a === "self") {
      const q = el.closest(".question");
      if (q.classList.contains("answered")) return;
      const ok = el.dataset.ok === "1";
      q.classList.add("answered", ok ? "correct" : "wrong");
      recordMistake(q.dataset.id, !ok);
      updateScore(q.closest(".quiz"));
    } else if (a === "flip") {
      el.classList.toggle("flipped");
    } else if (a === "card") {
      deckPos = (deckPos + Number(el.dataset.d) + deck.length) % deck.length;
      drawCard();
    }
  }

  let searchTimer;
  function onInput(e) {
    const t = e.target;
    if (t.id === "global-search") {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const v = t.value.trim();
        location.hash = v ? `#/search?q=${encodeURIComponent(v)}` : "#/";
      }, 250);
    } else if (t.dataset.filter) {
      const v = t.value.trim().toLowerCase();
      document.querySelectorAll(t.dataset.filter).forEach((n) => {
        n.style.display = !v || n.dataset.text.includes(v) ? "" : "none";
      });
    }
  }

  document.addEventListener("keydown", (e) => {
    if (!$(".flash")) return;
    if (e.key === "ArrowLeft") { deckPos = (deckPos + 1) % deck.length; drawCard(); }
    else if (e.key === "ArrowRight") { deckPos = (deckPos - 1 + deck.length) % deck.length; drawCard(); }
    else if (e.key === " ") { e.preventDefault(); $(".flash").classList.toggle("flipped"); }
  });

  // manifest.js נטען אחרי הקובץ הזה, לכן מחכים לטעינת הדף
  // בהדפסה: לפתוח את כל החלקים המקופלים, כדי שכל החומר יודפס
  window.addEventListener("beforeprint", () => document.querySelectorAll("#main details").forEach((d) => { d.open = true; }));
  window.addEventListener("DOMContentLoaded", init);
})();
