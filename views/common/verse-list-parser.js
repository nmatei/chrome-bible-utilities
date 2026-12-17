/**
 * Turn a pasted list of Bible references (commas, new lines, Roman numerals,
 * abbreviations, ranges) into one pin-ready line per reference.
 *
 * Book matching is the same as Add Ref's search: two characters minimum,
 * prefix of the name first, then substring, then bible-books.json
 * abbrev/alias. Unmatched lines stay as typed (status "custom").
 */

const VERSE_PARSER_DASHES = /[‐-―−]/g;

function getVerseBooks() {
  if (typeof BIBLE_BOOKS !== "undefined") {
    return BIBLE_BOOKS;
  }
  if (typeof require === "function") {
    return require("./bible-books.json");
  }
  return [];
}

function bookPinLabel(rec) {
  return rec && (rec.abbrev || rec.name);
}

function resolveBookKeyFromMap(book) {
  const resolved = resolveBookFromCatalog(String(book || ""), getCatalog([]));
  return resolved && resolved.status === "ok" ? resolved.key : undefined;
}

function verseLatinize(text) {
  if (typeof latinizeText === "function") {
    return latinizeText(text);
  }
  return text;
}

function normalizeBookQuery(raw) {
  let s = verseLatinize(String(raw || "")).toLowerCase();
  s = s.replace(/[.'’]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/^(first|1st|second|2nd|third|3rd|iii|ii|iv|i)\s+/, (all, w) => {
    const map = {
      first: "1",
      "1st": "1",
      second: "2",
      "2nd": "2",
      third: "3",
      "3rd": "3",
      i: "1",
      ii: "2",
      iii: "3",
      iv: "4"
    };
    return map[w.toLowerCase()] + " ";
  });
  return s.trim();
}

function splitNum(normalized) {
  const m = String(normalized || "").match(/^([1234])\s+(.+)$/);
  if (m) {
    return { num: m[1], stem: m[2] };
  }
  return { num: "", stem: String(normalized || "").trim() };
}

function uniqueByKey(recs) {
  const seen = new Set();
  const out = [];
  recs.forEach(r => {
    if (!r || seen.has(r.key)) {
      return;
    }
    seen.add(r.key);
    out.push(r);
  });
  return out;
}

function formText(form) {
  return form.num ? form.num + " " + form.stem : form.stem;
}

function formPrefixMatch(form, rec, q, n) {
  if (!formMatchesQuery(form, rec, q)) {
    return false;
  }
  const full = formText(form);
  return full.startsWith(n) || (!!q.stem && form.stem.startsWith(q.stem));
}

function formSubstringMatch(form, rec, q, n) {
  if (!formMatchesQuery(form, rec, q)) {
    return false;
  }
  const full = formText(form);
  return full.includes(n) || (!!q.stem && form.stem.includes(q.stem));
}

function resolveBookFromCatalog(bookRaw, catalog) {
  const n = normalizeBookQuery(bookRaw);
  if (!n || n.replace(/\s/g, "").length < 2) {
    return { status: "custom" };
  }
  const q = splitNum(n);
  const prefix = (catalog || []).find(rec => rec.forms.some(form => formPrefixMatch(form, rec, q, n)));
  if (prefix) {
    return { status: "ok", key: prefix.key, rec: prefix };
  }
  const sub = (catalog || []).find(rec => rec.forms.some(form => formSubstringMatch(form, rec, q, n)));
  if (sub) {
    return { status: "ok", key: sub.key, rec: sub };
  }
  return { status: "custom" };
}

function resolveBook(bookRaw, catalog, booksCacheObj) {
  if (typeof findBook === "function" && booksCacheObj && booksCacheObj.length) {
    const found = findBook(bookRaw, booksCacheObj);
    if (found && found.key) {
      const rec = (catalog || []).find(r => r.key === found.key);
      if (rec) {
        return { status: "ok", key: rec.key, rec };
      }
    }
  }
  return resolveBookFromCatalog(bookRaw, catalog);
}

function getCatalog(booksCacheObj) {
  const byKey = new Map();
  getVerseBooks().forEach(b => {
    const split = splitNum(normalizeBookQuery(b.name));
    const labels = [b.name, b.abbrev, b.key].concat(b.aliases || []);
    const forms = labels.filter(Boolean).map(label => splitNum(normalizeBookQuery(label)));
    byKey.set(b.key, {
      key: b.key,
      name: b.name,
      abbrev: b.abbrev || b.name,
      num: split.num,
      stem: split.stem,
      forms
    });
  });
  (booksCacheObj || []).forEach(b => {
    if (!b || !b.key || !b.name) {
      return;
    }
    const rec = byKey.get(b.key) || {
      key: b.key,
      name: b.name,
      abbrev: b.name,
      num: "",
      stem: "",
      forms: []
    };
    const split = splitNum(normalizeBookQuery(b.name));
    rec.forms.push(split);
    rec.num = rec.num || split.num;
    rec.stem = rec.stem || split.stem;
    byKey.set(b.key, rec);
  });
  return Array.from(byKey.values());
}

function formMatchesQuery(form, rec, q) {
  if (!form.stem) {
    return false;
  }
  if (q.num && !rec.num) {
    return false;
  }
  if (q.num && rec.num && rec.num !== q.num) {
    return false;
  }
  if (q.num && form.num && form.num !== q.num) {
    return false;
  }
  return true;
}

function formatSpansText(spans) {
  return (spans || [])
    .map(sp => (sp.to && sp.to !== sp.verse ? sp.verse + "-" + sp.to : String(sp.verse)))
    .join(",");
}

function formatVerseListText(name, chapter, spans) {
  if (!name || !chapter) {
    return name || "";
  }
  const tail = formatSpansText(spans);
  if (!tail) {
    return name + " " + chapter;
  }
  return name + " " + chapter + ":" + tail;
}

function formatVerseRefText(name, chapter, verse, to) {
  const spans = verse ? [{ verse, to: to || verse }] : [];
  return formatVerseListText(name, chapter, spans);
}

/**
 * Verse numbers to present from a same-chapter pin (ranges and comma lists).
 * Stops at `;` so a later chapter or book is a separate pin.
 * @param {String} text
 * @param {Number} [limit=4]
 * @returns {Number[]}
 */
function pinVerseNumbers(text, limit) {
  limit = limit == null ? 4 : limit;
  const raw = String(text || "");
  const sameChapter = raw.split(";")[0];
  const colon = sameChapter.lastIndexOf(":");
  if (colon < 0 || limit <= 0) {
    return [];
  }
  const tail = sameChapter.slice(colon + 1);
  const numbers = [];
  const re = /(\d+)(?:\s*-\s*(\d+))?/g;
  let m;
  while ((m = re.exec(tail)) && numbers.length < limit) {
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    const step = b >= a ? 1 : -1;
    for (let n = a; step > 0 ? n <= b : n >= b; n += step) {
      if (numbers.indexOf(n) === -1) {
        numbers.push(n);
      }
      if (numbers.length >= limit) {
        break;
      }
    }
  }
  return numbers;
}

function mergeSpans(spans) {
  if (!spans.length) {
    return [];
  }
  const sorted = spans
    .map(s => {
      const a = s.verse;
      const b = s.to || s.verse;
      return { verse: Math.min(a, b), to: Math.max(a, b) };
    })
    .sort((a, b) => a.verse - b.verse);
  const out = [{ verse: sorted[0].verse, to: sorted[0].to }];
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1];
    const cur = sorted[i];
    if (cur.verse <= last.to + 1) {
      last.to = Math.max(last.to, cur.to);
    } else {
      out.push({ verse: cur.verse, to: cur.to });
    }
  }
  return out;
}

function splitChunks(raw) {
  const text = String(raw || "").replace(VERSE_PARSER_DASHES, "-");
  const chunks = [];
  text.split(/\r?\n/).forEach(line => {
    line = line.replace(/^[-*•]+\s+/, "");
    line = line.replace(/^\d+\.\s+(?=[A-Za-zI])/, "");
    line.split(/\s*;\s*/).forEach(part => {
      const t = part.trim();
      if (t) {
        chunks.push(t);
      }
    });
  });
  return chunks;
}

function splitPieces(chunk) {
  return chunk
    .split(/\s*(?:,|&|(?:\band\b))\s*/i)
    .map(s => s.trim())
    .filter(Boolean);
}

function tidyPiece(raw) {
  let s = String(raw || "").replace(VERSE_PARSER_DASHES, "-");
  s = s.replace(/[“”"']/g, "");
  s = s.replace(/^[-*•]+\s+/, "");
  s = s.replace(/^(cf\.?|see also|see)\s+/i, "");
  s = s.replace(/\s*\([^)]*\)\s*$/, "");
  s = s.replace(/\b(chapters|chapter|chap|verses|verse|ver|vv|vs)\.?\b/gi, " ");
  s = s.replace(/\bv\.\s*/gi, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function classifyPiece(raw) {
  const piece = tidyPiece(raw);
  if (!piece) {
    return { type: "empty" };
  }

  if (/\d+\s*:\s*\d+\s*-\s*\d+\s*:\s*\d+/.test(piece)) {
    return { type: "review", text: piece };
  }

  let m = piece.match(/^(\d+)(?:\s*-\s*(\d+))?[a-c]?$/i);
  if (m) {
    const verse = parseInt(m[1], 10);
    const to = m[2] ? parseInt(m[2], 10) : verse;
    return { type: "verses", spans: [{ verse, to }] };
  }

  m = piece.match(/^(\d+)\s*[:.]\s*(\d+)[a-c]?(?:\s*-\s*(\d+)[a-c]?)?$/);
  if (m) {
    const verse = parseInt(m[2], 10);
    const to = m[3] ? parseInt(m[3], 10) : verse;
    return { type: "chapter", chapter: parseInt(m[1], 10), spans: [{ verse, to }] };
  }

  m = piece.match(/^(.*?)\s+(\d+)(?:\s*[:.\s]\s*(\d+)[a-c]?(?:\s*-\s*(\d+)[a-c]?)?)?$/);
  if (!m) {
    return { type: "custom", text: String(raw || "").trim() };
  }
  const bookRaw = m[1].trim();
  const chapter = parseInt(m[2], 10);
  const verse = m[3] ? parseInt(m[3], 10) : null;
  const to = m[4] ? parseInt(m[4], 10) : verse;
  if (!bookRaw || !chapter) {
    return { type: "custom", text: String(raw || "").trim() };
  }
  return {
    type: "ref",
    bookRaw,
    chapter,
    spans: verse ? [{ verse, to }] : []
  };
}

function makeItem(ctx, chapter, spans) {
  const name = ctx.rec ? bookPinLabel(ctx.rec) : ctx.bookRaw;
  const hasBook = !!(ctx.key && ctx.rec);
  const merged = spans || [];
  const first = merged[0];
  const verse = first ? first.verse : null;
  const single = merged.length === 1;
  const to = single && first.to && first.to !== first.verse ? first.to : null;
  const label = hasBook ? name : ctx.bookRaw || ctx.source;
  const text = formatVerseListText(label, chapter, merged) || ctx.source;
  return {
    source: ctx.source,
    text: text || ctx.source,
    key: hasBook ? ctx.key : null,
    status: ctx.status,
    note: ctx.note || "",
    bookRaw: ctx.bookRaw || "",
    chapter: chapter || null,
    verse: verse || null,
    to: to,
    spans: merged,
    candidates: uniqueByKey(ctx.candidates || []).map(r => ({ key: r.key, name: r.name }))
  };
}

function flushCtx(ctx, items) {
  if (!ctx) {
    return;
  }
  const merged = mergeSpans(ctx.spans || []);
  items.push(makeItem(ctx, ctx.chapter, merged));
}

function verseListResult(items) {
  return {
    items,
    cleanText: items.map(i => i.text).join("\n"),
    review: items.filter(i => i.status === "review")
  };
}

function parseVerseList(raw, booksCacheObj) {
  const catalog = getCatalog(booksCacheObj);
  const items = [];
  let ctx = null;

  splitChunks(raw).forEach(chunk => {
    splitPieces(chunk).forEach(piece => {
      const kind = classifyPiece(piece);
      if (kind.type === "empty") {
        return;
      }
      if (kind.type === "verses") {
        if (ctx && ctx.chapter) {
          ctx.spans = ctx.spans.concat(kind.spans);
          ctx.source = ctx.source + ", " + piece;
        } else {
          items.push({
            source: piece,
            text: piece,
            key: null,
            status: "custom",
            note: "Missing book",
            bookRaw: "",
            chapter: null,
            verse: kind.spans[0].verse,
            to: kind.spans[0].to !== kind.spans[0].verse ? kind.spans[0].to : null,
            candidates: []
          });
        }
        return;
      }
      if (kind.type === "chapter") {
        if (ctx && ctx.key) {
          flushCtx(ctx, items);
          ctx = {
            key: ctx.key,
            rec: ctx.rec,
            status: ctx.status,
            note: ctx.note,
            candidates: ctx.candidates,
            bookRaw: ctx.bookRaw,
            chapter: kind.chapter,
            spans: kind.spans,
            source: piece
          };
        } else {
          items.push({
            source: piece,
            text: piece,
            key: null,
            status: "custom",
            note: "Missing book",
            bookRaw: "",
            chapter: kind.chapter,
            verse: kind.spans[0].verse,
            to: kind.spans[0].to !== kind.spans[0].verse ? kind.spans[0].to : null,
            candidates: []
          });
        }
        return;
      }
      if (kind.type === "ref") {
        const resolved = resolveBook(kind.bookRaw, catalog, booksCacheObj);
        flushCtx(ctx, items);
        if (resolved.status !== "ok" || !resolved.key || !resolved.rec) {
          ctx = null;
          items.push({
            source: piece,
            text: piece,
            key: null,
            status: "custom",
            note: "",
            bookRaw: kind.bookRaw,
            chapter: kind.chapter,
            verse: kind.spans[0] ? kind.spans[0].verse : null,
            to: kind.spans[0] && kind.spans[0].to !== kind.spans[0].verse ? kind.spans[0].to : null,
            candidates: []
          });
          return;
        }
        ctx = {
          key: resolved.key,
          rec: resolved.rec,
          status: "ok",
          note: "",
          candidates: [resolved.rec],
          bookRaw: kind.bookRaw,
          chapter: kind.chapter,
          spans: kind.spans,
          source: piece
        };
        return;
      }
      flushCtx(ctx, items);
      ctx = null;
      items.push({
        source: kind.text || piece,
        text: kind.text || piece,
        key: null,
        status: "custom",
        note: "",
        bookRaw: "",
        chapter: null,
        verse: null,
        to: null,
        candidates: []
      });
    });
  });
  flushCtx(ctx, items);
  return verseListResult(items);
}

function summarizeVerseList(parsed) {
  const items = (parsed && parsed.items) || [];
  const n = items.filter(i => i.status === "ok").length;
  const c = items.filter(i => i.status === "custom").length;
  const refs = n + " reference" + (n === 1 ? "" : "s");
  if (!c) {
    return "Cleaned " + refs + ".";
  }
  return (
    "Cleaned " +
    refs +
    ". " +
    c +
    " other line" +
    (c === 1 ? "" : "s") +
    " kept as written."
  );
}

if (typeof globalThis === "object") {
  globalThis.resolveBookKeyFromMap = resolveBookKeyFromMap;
  globalThis.pinVerseNumbers = pinVerseNumbers;
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = {
    parseVerseList,
    verseListResult,
    summarizeVerseList,
    formatVerseRefText,
    formatVerseListText,
    formatSpansText,
    pinVerseNumbers,
    normalizeBookQuery,
    getVerseBooks,
    bookPinLabel,
    resolveBookKeyFromMap
  };
}
