/** Settings search: ranking + match ranges for highlighting (pure, unit-tested). */

export interface SearchEntry {
  /** Setting path ("combat.autoHeal") or keybind path ("keybinds.spike"). */
  path: string;
  label: string;
  description: string;
  keywords: string[];
  tab: string;
  tabLabel: string;
  group: string;
}

export interface SearchHit {
  entry: SearchEntry;
  score: number;
  /** [start, end) ranges inside entry.label to highlight. */
  ranges: Array<[number, number]>;
}

export function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/**
 * Every token must match the label, keywords, group, tab or description. Label hits weigh most,
 * word-start hits beat mid-word hits, and a label starting with the query wins outright.
 */
export function searchSettings(query: string, entries: readonly SearchEntry[], limit = 12): SearchHit[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const full = tokens.join(" ");
  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const label = entry.label.toLowerCase();
    const kw = entry.keywords.join(" ").toLowerCase();
    const ctx = `${entry.group} ${entry.tabLabel}`.toLowerCase();
    const desc = entry.description.toLowerCase();
    let score = 0;
    const ranges: Array<[number, number]> = [];
    let ok = true;
    for (const t of tokens) {
      const li = label.indexOf(t);
      if (li >= 0) {
        const wordStart = li === 0 || /[\s(/&+-]/.test(label[li - 1]!);
        score += wordStart ? 30 : 18;
        ranges.push([li, li + t.length]);
      } else if (kw.includes(t)) score += 12;
      else if (ctx.includes(t)) score += 8;
      else if (desc.includes(t)) score += 5;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (label.startsWith(full)) score += 40;
    else if (label.includes(full)) score += 15;
    score -= label.length * 0.05; // prefer shorter, more specific labels
    hits.push({ entry, score, ranges: mergeRanges(ranges) });
  }
  hits.sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));
  return hits.slice(0, limit);
}

/** Splits text into plain/highlighted segments for the given ranges. */
export function highlightSegments(text: string, ranges: Array<[number, number]>): Array<{ text: string; match: boolean }> {
  const out: Array<{ text: string; match: boolean }> = [];
  let pos = 0;
  for (const [s, e] of mergeRanges(ranges)) {
    if (s > pos) out.push({ text: text.slice(pos, s), match: false });
    if (e > s) out.push({ text: text.slice(s, e), match: true });
    pos = Math.max(pos, e);
  }
  if (pos < text.length) out.push({ text: text.slice(pos), match: false });
  return out;
}

/** Appends highlighted text to an element (uses <mark>, never innerHTML). */
export function renderHighlighted(el: HTMLElement, text: string, ranges: Array<[number, number]>): void {
  el.textContent = "";
  for (const seg of highlightSegments(text, ranges)) {
    if (seg.match) {
      const m = document.createElement("mark");
      m.textContent = seg.text;
      el.append(m);
    } else {
      el.append(seg.text);
    }
  }
}
