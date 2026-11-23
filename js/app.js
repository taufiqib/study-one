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
  window.STUDY = { addTopic, addLesson: addTopic, addSession };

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
    else if (p[0] === "search") html = viewSearch(q.get("q") || "");
    else if (p[0] === "c" && S.courses.has(p[1])) {
      const c = S.courses.get(p[1]);
      const sub = p[2];
      if (!sub) html = viewCourse(c, q.get("view"));
      else if (sub === "s") {
        const n = Number(p[3]);
        html = courseSessions(c).includes(n) ? viewSession(c, n, q.get("tab") || (sessionMeta(c, n).digest ? "digest" : "summary")) : viewNotFound();
      }
      else if (sub === "l") {
        const l = c.lessons.find((x) => String(x.number) === p[3]);
        html = l ? viewLesson(c, l, q.get("tab") || "summary") : viewNotFound();
      } else if (sub === "terms") html = viewTerms(c);
      else if (sub === "focus") html = viewFocus(c);
      else if (sub === "quiz") html = viewQuiz(c, q.get("mode") || "all", q.get("lesson"), q.get("s"));
      else if (sub === "cards") html = viewCards(c);
      else html = viewNotFound();
    } else html = viewNotFound();

    $("#main").innerHTML = html;
    renderSidebar();
    document.body.classList.remove("sidebar-open");
    if (!q.get("tab")) window.scrollTo(0, 0);
    afterRender();
  }

  /* ---------- סרגל צד ---------- */
  function renderSidebar() {
    const h = location.hash;
    const L = learned();
    let html = `<a class="side-home ${h === "" || h === "#/" ? "active" : ""}" href="#/">🏠 כל הקורסים</a>`;
    S.courses.forEach((c) => {
      const open = h.startsWith(`#/c/${encodeURIComponent(c.id)}`);
      html += `<div class="side-course ${open ? "open" : ""}">
        <a class="side-course-title c${c.color % 6}" href="${courseHref(c)}">${esc(c.name)}</a>`;
      if (open) {
        html += `<div class="side-links">
          <a href="${courseHref(c, "terms")}">📖 מילון מושגים</a>
          <a href="${courseHref(c, "focus")}">⚠️ המרצה הדגיש</a>
          <a href="${courseHref(c, "quiz")}">✍️ תרגול</a>
          <a href="${courseHref(c, "cards")}">🃏 כרטיסיות</a>
        </div>`;
        const ss = courseSessions(c);
        if (ss.length) {
          html += `<div class="side-label">שיעורים</div><ol class="side-lessons">`;
          ss.forEach((n) => {
            const active = h.split("?")[0] === sessionHref(c, n);
            html += `<li><a class="${active ? "active" : ""}" href="${sessionHref(c, n)}">
              <span class="num">${n}</span><span class="t">שיעור ${n}${sessionMeta(c, n).date ? ` · ${esc(sessionMeta(c, n).date)}` : ""}</span>${L[sessionKey(c, n)] ? '<span class="ok">✓</span>' : ""}</a></li>`;
          });
          html += `</ol><div class="side-label">נושאים</div>`;
        }
        html += `<ol class="side-lessons">`;
        c.lessons.forEach((l) => {
          const active = h.startsWith(lessonHref(l).split("?")[0]) && h.split("?")[0] === lessonHref(l).split("?")[0];
          html += `<li><a class="${active ? "active" : ""}" href="${lessonHref(l)}">
            <span class="num">${l.number}</span><span class="t">${esc(l.title)}</span>${!ss.length && L[lessonKey(l)] ? '<span class="ok">✓</span>' : ""}</a></li>`;
        });
        html += `</ol>`;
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
        <div class="cc-stats">${courseSessions(c).length ? `<span>${courseSessions(c).length} שיעורים</span>` : ""}<span>${c.lessons.length} נושאים</span><span>${nTerms} מושגים</span><span>${nQ} שאלות</span></div>
        <div class="bar"><div style="width:${pr.pct}%"></div></div>
        <div class="muted small">${pr.done}/${pr.total} ${pr.unit} נלמדו</div>
      </a>`;
    });
    return `<section class="hero">
        <h1>${esc(S.manifest.siteTitle || "מערכת לימוד")}</h1>
        <p class="muted">${esc(S.manifest.subtitle || "בחר קורס כדי להתחיל ללמוד")}</p>
      </section>
      <div class="course-grid">${cards}</div>`;
  }

  /* ---------- דף קורס ---------- */
  function viewCourse(c, view) {
    const pr = courseProgress(c);
    const ss = courseSessions(c);
    if (view === "topics" || view === "sessions") store.set("view:" + c.id, view);
    const mode = ss.length ? (view || store.get("view:" + c.id, "sessions")) : "topics";
    const L = learned();
    const lessonCard = (l) => `<a class="lesson-card ${L[lessonKey(l)] ? "done" : ""}" href="${lessonHref(l)}">
        <div class="lc-num">${l.number}</div>
        <div class="lc-body">
          <h3>${esc(l.title)}</h3>
          ${l.overview ? `<p class="muted">${esc(plain(l.overview).slice(0, 140))}${plain(l.overview).length > 140 ? "…" : ""}</p>` : ""}
          <div class="chips">
            ${l.lessons ? `<span class="chip">${esc(l.lessons)}</span>` : ""}
            ${l.status === "in_progress" ? `<span class="chip prog">🚧 הנושא עוד לא הושלם</span>` : ""}
            ${l.date ? `<span class="chip">${esc(l.date)}</span>` : ""}
            <span class="chip">${l.terms.length} מושגים</span>
            ${l.emphasized.length ? `<span class="chip warn">⚠️ ${l.emphasized.length}</span>` : ""}
          </div>
        </div>
        ${L[lessonKey(l)] ? '<div class="lc-ok">✓</div>' : ""}
      </a>`;

    const sessionCard = (n) => {
      const tps = sessionTopics(c, n), m = sessionMeta(c, n);
      const nT = sessionEntries(c, n, "terms").length, nE = sessionEntries(c, n, "emphasized").length, nQ = sessionEntries(c, n, "questions").length;
      return `<a class="lesson-card ${L[sessionKey(c, n)] ? "done" : ""}" href="${sessionHref(c, n)}">
        <div class="lc-num">${n}</div>
        <div class="lc-body">
          <h3>שיעור ${n}${m.title ? ": " + esc(m.title) : ""}</h3>
          <p class="muted">${tps.map((l) => esc(l.title)).join(" · ")}</p>
          <div class="chips">
            ${m.date ? `<span class="chip">${esc(m.date)}</span>` : ""}
            <span class="chip">${tps.length} נושאים</span>
            <span class="chip">${nT} מושגים</span>
            ${nE ? `<span class="chip warn">⚠️ ${nE}</span>` : ""}
            <span class="chip">${nQ} שאלות</span>
          </div>
        </div>
        ${L[sessionKey(c, n)] ? '<div class="lc-ok">✓</div>' : ""}
      </a>`;
    };

    let list;
    if (mode === "sessions") {
      const loose = c.lessons.filter((l) => !SESSION_FIELDS.some((f) => (l[f] || []).some((x) => sessOf(x, l).length)));
      list = `<div class="lesson-list">${ss.map(sessionCard).join("")}</div>
        ${loose.length ? `<h3 class="muted">לא משויך לשיעור</h3><div class="lesson-list">${loose.map(lessonCard).join("")}</div>` : ""}`;
    } else if (!c.lessons.length) {
      list = empty("עדיין אין נושאים בקורס הזה. הוסף קובץ נושא לתיקייה <code>data</code> ורשום אותו ב-<code>manifest.js</code>.");
    } else {
      list = `<div class="lesson-list">${c.lessons.map(lessonCard).join("")}</div>`;
    }

    return `${crumbs([["כל הקורסים", "#/"], [c.name]])}
      <header class="page-head c${c.color % 6}">
        <div><h1>${esc(c.icon || "📘")} ${esc(c.name)}</h1>
        ${c.lecturer ? `<div class="muted">${esc(c.lecturer)}</div>` : ""}</div>
        <div class="progress-box"><div class="bar"><div style="width:${pr.pct}%"></div></div><span class="small muted">${pr.done}/${pr.total} ${pr.unit} נלמדו</span></div>
      </header>
      <div class="tools-grid">
        <a href="${courseHref(c, "terms")}" class="tool"><b>📖 מילון מושגים</b><span>${allOf(c, "terms").length} מושגים מכל הנושאים</span></a>
        <a href="${courseHref(c, "focus")}" class="tool"><b>⚠️ המרצה הדגיש</b><span>${allOf(c, "emphasized").length} נקודות חשובות למבחן</span></a>
        <a href="${courseHref(c, "quiz")}" class="tool"><b>✍️ תרגול</b><span>${allOf(c, "questions").length} שאלות לבדיקה עצמית</span></a>
        <a href="${courseHref(c, "cards")}" class="tool"><b>🃏 כרטיסיות</b><span>שינון מושגים מהיר</span></a>
      </div>
      ${ss.length ? `<div class="seg">
        <a href="${courseHref(c)}?view=sessions" class="${mode === "sessions" ? "on" : ""}">לפי שיעורים (${ss.length})</a>
        <a href="${courseHref(c)}?view=topics" class="${mode !== "sessions" ? "on" : ""}">לפי נושאים (${c.lessons.length})</a>
      </div>` : `<h2>נושאי הקורס</h2>`}
      ${list}`;
  }

  /* ---------- דף נושא ---------- */
  function viewLesson(c, l, tab) {
    const L = learned();
    const isDone = !!L[lessonKey(l)];
    const tabs = [
      ["summary", "📄 סיכום"],
      ["terms", `📖 מושגים (${l.terms.length})`],
      ["focus", `⚠️ חשוב למבחן (${l.emphasized.length + l.not_in_slides.length})`],
      ...(l.formulas.length ? [["formulas", `∑ נוסחאות (${l.formulas.length})`]] : []),
      ["quiz", `✍️ תרגול (${l.questions.length})`],
    ];
    const idx = c.lessons.indexOf(l);
    const prev = c.lessons[idx - 1], next = c.lessons[idx + 1];

    let body = "";
    if (tab === "terms") body = termsList(l.terms.map((t, i) => ({ item: t, lesson: l, i })), false);
    else if (tab === "focus") body = focusBlock(l);
    else if (tab === "formulas") body = formulasBlock(l);
    else if (tab === "quiz") body = quizBlock(l.questions.map((q, i) => ({ item: q, lesson: l, i })), false);
    else body = summaryBlock(l);

    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], [`נושא ${l.number}`]])}
      <header class="lesson-head">
        <div>
          <div class="muted small">נושא ${l.number}${l.lessons ? " · " + esc(l.lessons) : ""}${l.date ? " · " + esc(l.date) : ""}</div>
          <h1>${esc(l.title)}</h1>
          ${l.status === "in_progress" ? `<span class="chip prog">🚧 הנושא עוד לא הושלם</span>` : ""}
        </div>
        <button class="btn ${isDone ? "btn-done" : ""}" data-action="toggle-learned" data-key="${esc(lessonKey(l))}">${isDone ? "✓ נלמד" : "סמן כנלמד"}</button>
      </header>
      <div class="tabs">${tabs.map(([k, t]) => `<a href="${lessonHref(l, k)}" class="${tab === k ? "on" : ""}">${t}</a>`).join("")}</div>
      <div class="tab-body">${body}</div>
      <div class="pager">
        ${prev ? `<a class="btn ghost" href="${lessonHref(prev)}">→ נושא ${prev.number}: ${esc(prev.title)}</a>` : "<span></span>"}
        ${next ? `<a class="btn ghost" href="${lessonHref(next)}">נושא ${next.number}: ${esc(next.title)} ←</a>` : "<span></span>"}
      </div>`;
  }

  function summaryBlock(l) {
    let h = "";
    if (l.overview) h += `<div class="overview"><h2>בקצרה</h2>${md(l.overview, { headingBase: 3 })}</div>`;
    if (l.sections.length > 1) {
      h += `<nav class="toc"><b>תוכן העניינים</b><ol>${l.sections.map((s, i) => `<li><a href="#" data-action="scroll-to" data-target="sec-${i}">${esc(s.title)}</a></li>`).join("")}</ol></nav>`;
    }
    const c = S.courses.get(l.courseId);
    h += l.sections.map((s, i) => sectionHtml(l, s, `sec-${i}`, sessChips(c, s, l))).join("");
    if (!l.sections.length && !l.overview) h += empty("אין עדיין סיכום לנושא הזה.");
    return h;
  }

  function sectionHtml(l, s, id, extraChips) {
    return `<section class="sum-section" id="${id}">
        <h2>${esc(s.title)} ${s.slides ? `<span class="chip">שקפים <bdi dir="ltr">${esc(s.slides)}</bdi></span>` : ""}${s.source ? ` <span class="chip">${esc(s.source)}</span>` : ""}${extraChips ? " " + extraChips : ""}</h2>
        ${md(s.content, { headingBase: 3 })}
        ${(s.lecture_only || []).length ? `<div class="callout lecture"><b>📌 ${esc(s.notes_title || l.notes_title || "נאמר בהרצאה ולא מופיע בשקפים")}</b><ul>${s.lecture_only.map((x) => `<li>${il(x)}</li>`).join("")}</ul></div>` : ""}
      </section>`;
  }

  /* ---------- דף שיעור: כל מה שנלמד בשיעור אחד, מכל הנושאים ---------- */
  function viewSession(c, n, tab) {
    const L = learned();
    const key = sessionKey(c, n), isDone = !!L[key], m = sessionMeta(c, n);
    const E = (f) => sessionEntries(c, n, f);
    const secs = E("sections"), terms = E("terms"), emph = E("emphasized"), nis = E("not_in_slides"), forms = E("formulas"), qs = E("questions");
    const tabs = [
      ...(m.digest ? [["digest", "⭐ תמצית למבחן"]] : []),
      ["summary", "📄 סיכום מלא"],
      ["terms", `📖 מושגים (${terms.length})`],
      ["focus", `⚠️ חשוב למבחן (${emph.length + nis.length})`],
      ...(forms.length ? [["formulas", `∑ נוסחאות (${forms.length})`]] : []),
      ["quiz", `✍️ תרגול (${qs.length})`],
    ];
    const ss = courseSessions(c), idx = ss.indexOf(n), prev = ss[idx - 1], next = ss[idx + 1];
    const byTopic = (entries) => c.lessons.map((l) => [l, entries.filter((e) => e.lesson === l)]).filter(([, a]) => a.length);

    let body = "";
    if (tab === "digest" && m.digest) {
      body = `<div class="digest">
          <p class="muted small">עמוד אחד לחזרה לפני מבחן. התמצית נכתבה מתוך הסיכום המלא ואינה מחליפה אותו.</p>
          ${md(m.digest, { headingBase: 2 })}
        </div>
        <div class="digest-next">
          <a class="btn ghost" href="${sessionHref(c, n, "summary")}">📄 לסיכום המלא</a>
          <a class="btn ghost" href="${sessionHref(c, n, "quiz")}">✍️ לתרגול של השיעור (${qs.length})</a>
        </div>`;
    } else if (tab === "terms") body = termsList(terms, true);
    else if (tab === "focus") {
      body = byTopic(emph.concat(nis)).map(([l]) => `<section class="focus-group">
        <h2><a href="${lessonHref(l)}">נושא ${l.number}: ${esc(l.title)}</a></h2>
        <div class="focus-list">${emph.filter((e) => e.lesson === l).map((e) => focusItem(e.item)).join("")}${nis.filter((e) => e.lesson === l).map((e) => focusItem(e.item, "lecture")).join("")}</div></section>`).join("") || empty("אין נקודות מודגשות בשיעור הזה.");
    } else if (tab === "formulas") {
      body = `<div class="formula-list">${forms.map(({ item: f }) => `<div class="formula">
        <h3>${esc(f.name)}</h3><pre class="f">${esc(f.formula)}</pre>${f.explanation ? md(f.explanation, { headingBase: 4 }) : ""}</div>`).join("")}</div>`;
    } else if (tab === "quiz") body = quizBlock(qs, true);
    else {
      const groups = byTopic(secs);
      body = `<nav class="toc"><b>מה נלמד בשיעור</b>${groups.map(([l, a]) => `<div class="toc-topic"><a href="#" data-action="scroll-to" data-target="tp-${l.number}">נושא ${l.number}: ${esc(l.title)}</a></div>
          <ol>${a.map((e) => `<li><a href="#" data-action="scroll-to" data-target="sec-${l.number}-${e.i}">${esc(e.item.title)}</a></li>`).join("")}</ol>`).join("")}</nav>`;
      body += groups.map(([l, a]) => `<div class="topic-divider" id="tp-${l.number}"><span>נושא ${l.number}</span><a href="${lessonHref(l)}">${esc(l.title)}</a></div>
        ${a.map((e) => sectionHtml(l, e.item, `sec-${l.number}-${e.i}`, sessOf(e.item, l).length > 1 ? `<span class="chip">נלמד גם בשיעור ${sessOf(e.item, l).filter((x) => x !== n).join(", ")}</span>` : "")).join("")}`).join("");
      if (!secs.length) body = empty("אין עדיין סיכום לשיעור הזה.");
    }

    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], [`שיעור ${n}`]])}
      <header class="lesson-head">
        <div>
          <div class="muted small">שיעור ${n}${m.date ? " · " + esc(m.date) : ""} · ${sessionTopics(c, n).length} נושאים</div>
          <h1>שיעור ${n}${m.title ? ": " + esc(m.title) : ""}</h1>
        </div>
        <button class="btn ${isDone ? "btn-done" : ""}" data-action="toggle-learned" data-key="${esc(key)}">${isDone ? "✓ נלמד" : "סמן כנלמד"}</button>
      </header>
      <div class="tabs">${tabs.map(([k, t]) => `<a href="${sessionHref(c, n, k)}" class="${tab === k ? "on" : ""}">${t}</a>`).join("")}</div>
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
      ${lesson ? `<a class="chip" href="${lessonHref(lesson)}">נושא ${lesson.number}: ${esc(lesson.title)}</a>` : ""}</div>
    </div>`;
  }

  function formulasBlock(l) {
    return `<div class="formula-list">${l.formulas.map((f) => `<div class="formula">
        <h3>${esc(f.name)}</h3><pre class="f">${esc(f.formula)}</pre>${f.explanation ? md(f.explanation, { headingBase: 4 }) : ""}
      </div>`).join("")}</div>`;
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
          ${withLesson ? `<a class="chip" href="${lessonHref(lesson)}">נושא ${lesson.number}: ${esc(lesson.title)}</a>` : ""}
        </article>`).join("")}</div>`;
  }

  function viewTerms(c) {
    const entries = allOf(c, "terms").sort((a, b) => a.item.term.localeCompare(b.item.term, "he"));
    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], ["מילון מושגים"]])}
      <h1>📖 מילון מושגים · ${esc(c.name)}</h1>
      <p class="muted">${entries.length} מושגים מכל הנושאים, בסדר אלפביתי.</p>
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
    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], ["המרצה הדגיש"]])}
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
          ${withLesson ? `<a class="chip" href="${lessonHref(lesson)}">נושא ${lesson.number}</a>` : ""}`;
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
    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], ["תרגול"]])}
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
    return `${crumbs([["כל הקורסים", "#/"], [c.name, courseHref(c)], ["כרטיסיות"]])}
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
      const where = (kind, text, href, title) => { const s = snip(text); if (s) hits.push({ c, l, kind, s, href, title }); };
      l.terms.forEach((t) => where("מושג", t.term + " — " + t.definition, lessonHref(l, "terms"), t.term));
      where("נושא", l.title + " " + l.overview, lessonHref(l), l.title);
      l.sections.forEach((s) => where("סיכום", s.title + " — " + s.content + " " + (s.lecture_only || []).join(" "), lessonHref(l), s.title));
      l.emphasized.concat(l.not_in_slides).forEach((e) => where("חשוב למבחן", typeof e === "string" ? e : e.text, lessonHref(l, "focus"), "נקודה חשובה"));
      l.questions.forEach((q) => where("שאלה", q.q, lessonHref(l, "quiz"), "שאלת תרגול"));
    }));
    const order = { "מושג": 0, "נושא": 1, "חשוב למבחן": 2, "סיכום": 3, "שאלה": 4 };
    hits.sort((a, b) => order[a.kind] - order[b.kind]);

    return `<h1>תוצאות עבור "${esc(query)}"</h1><p class="muted">${hits.length} תוצאות</p>
      <div class="results">${hits.slice(0, 200).map((h) => `<a class="result" href="${h.href}">
        <div class="r-meta"><span class="chip">${h.kind}</span><span class="muted small">${esc(h.c.name)} · נושא ${h.l.number}: ${esc(h.l.title)}</span></div>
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
    if (!el) return;
    const a = el.dataset.action;

    if (a === "toggle-theme") {
      const cur = document.documentElement.dataset.theme ||
        (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      const nxt = cur === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = nxt;
      store.set("theme", nxt);
    } else if (a === "toggle-sidebar") {
      document.body.classList.toggle("sidebar-open");
    } else if (a === "toggle-learned") {
      const L = learned();
      if (L[el.dataset.key]) delete L[el.dataset.key]; else L[el.dataset.key] = true;
      store.set("learned", L);
      route();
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
  window.addEventListener("DOMContentLoaded", init);
})();
