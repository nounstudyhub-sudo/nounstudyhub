import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryAudit, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { generateAIResponse } from "@/lib/ai";
import { legacyUnitBlocks, sanitizeSummaryBlocks } from "@/lib/summary-blocks";

const AI_TEXT_CHUNK_SIZE = 11_000;

function splitAiText(text: string) {
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > AI_TEXT_CHUNK_SIZE) {
    let splitAt = remaining.lastIndexOf("\n", AI_TEXT_CHUNK_SIZE);
    if (splitAt < AI_TEXT_CHUNK_SIZE * 0.6) splitAt = remaining.lastIndexOf(" ", AI_TEXT_CHUNK_SIZE);
    if (splitAt < AI_TEXT_CHUNK_SIZE * 0.6) splitAt = AI_TEXT_CHUNK_SIZE;
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const unitId = objectIdOrNull((await params).id);
  if (!unitId) return Response.json({ error: "Unit not found." }, { status: 404 });
  let body: { mode?: unknown; text?: unknown; apply?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const text = typeof body.text === "string" ? body.text.replace(/\u0000/g, "").slice(0, 50000).trim() : "";
  if (!text) return Response.json({ error: "Paste text to convert." }, { status: 400 });
  await connectToDatabase();
  const unit = await Summary.findById(unitId);
  if (!unit) return Response.json({ error: "Unit not found." }, { status: 404 });
  let blocks;
  if (body.mode === "ai") {
    const textChunks = splitAiText(text);
    const generatedBlocks: ReturnType<typeof sanitizeSummaryBlocks> = [];
    for (const [index, chunk] of textChunks.entries()) {
      const result = await generateAIResponse({
        failureContext: { source: "admin", feature: "unit_conversion" },
        jsonMode: true,
        maxOutputTokens: 7000,
        validateJson: (value) => Boolean(value && typeof value === "object" && Array.isArray((value as { blocks?: unknown }).blocks)),
        systemPrompt: "Organise supplied textbook text into summary blocks. Do not add or omit important details. Return JSON only.",
        userPrompt: [
          `Convert source chunk ${index + 1} of ${textChunks.length}.`,
          'Use exactly {"blocks":[...]}.',
          "Definitions first, then section/formula/table/compare/steps/callout/list blocks, and recap last.",
          `<text>\n${chunk}\n</text>`,
        ].join("\n\n"),
      });
      const parsed = JSON.parse(result.text) as { blocks?: unknown };
      generatedBlocks.push(...sanitizeSummaryBlocks(parsed.blocks));
    }
    blocks = generatedBlocks;
  } else {
    const blocksByText: ReturnType<typeof legacyUnitBlocks> = [];
    const lines = text.split(/\r?\n/);
    let sectionHeading = "";
    let sectionBody: string[] = [];
    let listItems: string[] = [];
    const flushSection = () => {
      if (sectionHeading && sectionBody.length) blocksByText.push({ type: "section", heading: sectionHeading, body: sectionBody.join("\n").trim() });
      sectionHeading = "";
      sectionBody = [];
    };
    const flushList = () => {
      if (listItems.length) blocksByText.push({ type: "list", style: "bullet", items: listItems });
      listItems = [];
    };
    for (const line of lines) {
      const numbered = line.match(/^\s*\d+(?:\.\d+)*\.\s*(.+)$/);
      const bullet = line.match(/^\s*-\s+(.+)$/);
      if (numbered) {
        flushList();
        flushSection();
        sectionHeading = numbered[1].trim();
      } else if (bullet) {
        flushSection();
        listItems.push(bullet[1].trim());
      } else if (line.trim()) {
        flushList();
        sectionBody.push(line.trim());
      }
    }
    flushList();
    flushSection();
    blocks = blocksByText.length ? blocksByText : legacyUnitBlocks(text);
  }
  if (!blocks.length) return Response.json({ error: "No valid blocks could be created." }, { status: 422 });
  if (body.apply === true) {
    await unit.updateOne({
      pendingRevision: {
        title: unit.title,
        content: text,
        blocks,
        status: "published",
        source: "ai",
        generatedAt: new Date(),
      },
      updatedAt: new Date(),
    });
  }
  const moduleDoc = await Module.findById(unit.moduleId).select("courseId").lean();
  await SummaryAudit.create({ courseId: moduleDoc?.courseId, moduleId: unit.moduleId, unitId, action: "convert", actor: "Khalifa", detail: { mode: body.mode === "ai" ? "ai" : "local" } });
  return Response.json({ blocks, revisionCreated: true });
}
