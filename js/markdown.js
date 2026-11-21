/*
 * ממיר Markdown פשוט ל-HTML (בלי ספריות חיצוניות).
 * תומך: כותרות, מודגש, נטוי, `קוד`, רשימות, ציטוט (>), טבלאות, בלוק קוד,
 * ==הדגשה==, וחותמות זמן [00:12:34] שהופכות לתגית.
 */
(function () {
  "use strict";

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
      .replace(/==([^=]+)==/g, "<mark>$1</mark>")
      .replace(/\[(?:ש(\d+) )?(\d{1,2}:\d{2}(?::\d{2})?)\]/g, (m, l, t) =>
        `<span class="ts" title="חותמת זמן בהקלטה${l ? " של שיעור " + l : ""}">⏱ ${l ? "שיעור " + l + " · " : ""}${t}</span>`);
  }

  const isUl = (l) => /^\s*[-*•]\s+/.test(l);
  const isOl = (l) => /^\s*\d+[.)]\s+/.test(l);
  const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
  const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);

  function splitRow(l) {
    return l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  }

  function render(src, opts) {
    const base = (opts && opts.headingBase) || 2;
    const lines = String(src || "").replace(/\r/g, "").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) { i++; continue; }

      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
        continue;
      }

      let m = line.match(/^(#{1,4})\s+(.*)/);
      if (m) {
        const lvl = Math.min(m[1].length + base - 1, 6);
        out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
        i++;
        continue;
      }

      if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && isTableRow(lines[i])) rows.push(splitRow(lines[i++]));
        out.push(
          `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
        );
        continue;
      }

      if (isUl(line) || isOl(line)) {
        const ordered = isOl(line);
        const test = ordered ? isOl : isUl;
        const items = [];
        while (i < lines.length && (test(lines[i]) || ((isUl(lines[i]) || isOl(lines[i])) && /^\s{2,}/.test(lines[i])))) {
          const sub = /^\s{2,}/.test(lines[i]);
          items.push(`<li${sub ? ' class="sub"' : ""}>${inline(lines[i].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""))}</li>`);
          i++;
        }
        const tag = ordered ? "ol" : "ul";
        out.push(`<${tag}>${items.join("")}</${tag}>`);
        continue;
      }

      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        out.push(`<blockquote>${buf.map(inline).join("<br>")}</blockquote>`);
        continue;
      }

      const buf = [];
      while (
        i < lines.length && lines[i].trim() && !/^```/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) &&
        !isUl(lines[i]) && !isOl(lines[i]) && !/^\s*>/.test(lines[i]) && !isTableRow(lines[i])
      ) buf.push(lines[i++]);
      out.push(`<p>${buf.map(inline).join("<br>")}</p>`);
    }
    return out.join("\n");
  }

  window.renderMarkdown = render;
  window.renderInline = inline;
  window.escapeHtml = esc;
})();
