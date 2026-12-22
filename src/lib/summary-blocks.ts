export type SummaryBlock =
  | { type: "definitions"; items: { term: string; meaning: string }[] }
  | { type: "section"; heading: string; body: string }
  | { type: "formula"; label?: string; expression: string }
  | { type: "table"; caption: string; columns: string[]; rows: string[][]; highlightRows: number[] }
  | { type: "compare"; leftTitle: string; leftText: string; rightTitle: string; rightText: string }
  | { type: "steps"; intro: string; items: { text: string; formula?: string }[] }
  | { type: "callout"; kind: "key_point" | "example" | "exam_tip" | "note"; text: string }
  | { type: "list"; style: "bullet" | "numbered"; items: string[] }
  | { type: "image"; src: string; alt: string; caption: string }
  | { type: "recap"; items: string[] };

function text(value: unknown, limit = 5000) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, limit) : "";
}

export function sanitizeSummaryBlocks(value: unknown): SummaryBlock[] {
  if (!Array.isArray(value)) return [];
  const output: SummaryBlock[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    if (row.type === "definitions" && Array.isArray(row.items)) {
      const items = row.items.map((item) => {
        const entry = item as Record<string, unknown>;
        return { term: text(entry.term, 180), meaning: text(entry.meaning, 1200) };
      }).filter((item) => item.term && item.meaning).slice(0, 100);
      if (items.length) output.push({ type: "definitions", items });
    } else if (row.type === "section") {
      const heading = text(row.heading, 180);
      const body = text(row.body, 10000);
      if (heading && body) output.push({ type: "section", heading, body });
    } else if (row.type === "formula") {
      const expression = text(row.expression, 1200);
      if (expression) output.push({ type: "formula", ...(text(row.label, 180) ? { label: text(row.label, 180) } : {}), expression });
    } else if (row.type === "table") {
      const columns = Array.isArray(row.columns) ? row.columns.map((item) => text(item, 180)).filter(Boolean).slice(0, 30) : [];
      const rows = Array.isArray(row.rows)
        ? row.rows.map((item) => Array.isArray(item) ? item.map((cell) => text(cell, 500)).slice(0, 30) : []).filter((item) => item.length).slice(0, 100)
        : [];
      if (columns.length && rows.length) output.push({
        type: "table",
        caption: text(row.caption, 180),
        columns,
        rows,
        highlightRows: Array.isArray(row.highlightRows) ? row.highlightRows.filter((item): item is number => Number.isInteger(item)).slice(0, 100) : [],
      });
    } else if (row.type === "compare") {
      const leftTitle = text(row.leftTitle, 180);
      const rightTitle = text(row.rightTitle, 180);
      const leftText = text(row.leftText, 5000);
      const rightText = text(row.rightText, 5000);
      if (leftTitle && rightTitle) output.push({ type: "compare", leftTitle, leftText, rightTitle, rightText });
    } else if (row.type === "steps") {
      const items = Array.isArray(row.items)
        ? row.items.map((item) => {
            const entry = item as Record<string, unknown>;
            return { text: text(entry?.text, 1200), ...(text(entry?.formula, 1200) ? { formula: text(entry?.formula, 1200) } : {}) };
          }).filter((item) => item.text).slice(0, 100)
        : [];
      if (items.length) output.push({ type: "steps", intro: text(row.intro, 1200), items });
    } else if (row.type === "callout") {
      const kind = row.kind;
      const calloutKinds = ["key_point", "example", "exam_tip", "note"] as const;
      if (calloutKinds.includes(kind as typeof calloutKinds[number])) {
        const calloutText = text(row.text, 3000);
        if (calloutText) output.push({ type: "callout", kind: kind as typeof calloutKinds[number], text: calloutText });
      }
    } else if (row.type === "list") {
      const items = Array.isArray(row.items) ? row.items.map((item) => text(item, 1200)).filter(Boolean).slice(0, 100) : [];
      if (items.length) output.push({ type: "list", style: row.style === "numbered" ? "numbered" : "bullet", items });
    } else if (row.type === "image") {
      const src = text(row.src, 1000);
      if (src) output.push({ type: "image", src, alt: text(row.alt, 300), caption: text(row.caption, 500) });
    } else if (row.type === "recap") {
      const items = Array.isArray(row.items) ? row.items.map((item) => text(item, 1200)).filter(Boolean).slice(0, 8) : [];
      if (items.length) output.push({ type: "recap", items });
    }
  }
  const withoutDefinitions = output.filter((block) => block.type !== "definitions");
  const definitions = output.filter((block) => block.type === "definitions").slice(0, 1);
  const withoutRecap = withoutDefinitions.filter((block) => block.type !== "recap");
  const recaps = withoutDefinitions.filter((block) => block.type === "recap").slice(-1);
  return [...definitions, ...withoutRecap, ...recaps];
}

export function legacyUnitBlocks(content: string): SummaryBlock[] {
  const clean = content.replace(/\u0000/g, "").trim();
  if (!clean) return [];
  return [{ type: "section", heading: "Study summary", body: clean }];
}
