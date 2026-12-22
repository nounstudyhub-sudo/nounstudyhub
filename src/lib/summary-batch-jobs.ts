import "server-only";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, CourseMaterialChunk, CourseMaterialJob, Module, Summary, SummaryBatch, objectIdOrNull } from "@/db/models";
import { generateAIResponse } from "@/lib/ai";
import { sanitizeSummaryBlocks, type SummaryBlock } from "@/lib/summary-blocks";
import { createNotification } from "@/lib/notifications";
import { createSignedCoursePdfUrl, type MaterialType } from "@/lib/course-storage";

export const SUMMARY_NOTIFY_SCOPE = (process.env.SUMMARY_NOTIFY_SCOPE?.trim().toLowerCase() === "all" ? "all" : "interested") as "all" | "interested";
const STRUCTURE_TEXT_CHARS = 12_000;
const MAX_RAW_PDF_BYTES = 5 * 1024 * 1024;

type RawStructure = {
  modules: { title: string; position: number; units: { number: number; title: string; sourcePages: number[] }[] }[];
  inferred: boolean;
};
type SummaryPdfMedia = {
  mimeType: "application/pdf";
  data: string;
  byteLength: number;
  fileName: string;
};
type AiStructureResponse = {
  modules: (Record<string, unknown> & {
    title: string;
    units: (Record<string, unknown> & { title: string })[];
  })[];
};

function sentenceCase(value: string) {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function dropExcludedSections(text: string) {
  return text
    .replace(/\bcontents\b[\s\S]*?(?=\b(?:module|unit|\d+\.\d+|1\.0)\b)/gi, "\n")
    .replace(/\b(?:objectives?|tutor[- ]marked assignment|references?|further reading)\b[\s\S]*?(?=\b(?:module|unit|\d+\.\d+|1\.0)\b)/gi, "\n");
}

function cleanSourceText(text: string) {
  return dropExcludedSections(text)
    .replace(/^[\s]*page\s*\d+[\s]*$/gm, "")
    .replace(/\s+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseSummaryStructure(text: string): RawStructure | null {
  const cleaned = cleanSourceText(text);
  const moduleMatches = [...cleaned.matchAll(/(?:^|\n)\s*(?:module\s+(\d+))(?:\s+[-—:]?\s*([A-Z][A-Za-z0-9 &'(),/-]*))?/gi)];
  const unitMatches = [...cleaned.matchAll(/(?:^|\n)\s*(?:unit\s+(\d+))(?:\s+[-—:]?\s*([A-Za-z][A-Za-z0-9 &'(),/-]*))?/gi)];
  if (!moduleMatches.length && !unitMatches.length) return null;
  const moduleRows = moduleMatches.map((match, index) => ({
    number: Number(match[1]),
    titleRaw: (match[2] ?? "").trim(),
    index: match.index ?? 0,
    position: index,
  }));
  const modules = moduleRows.length ? moduleRows.map((row, index) => ({
    title: row.titleRaw ? sentenceCase(row.titleRaw) : `Module ${row.number}`,
    position: row.position,
    units: [] as RawStructure["modules"][number]["units"],
  })) : unitMatches.length ? [{ title: "Module 1", position: 0, units: [] as RawStructure["modules"][number]["units"] }] : [];

  const unitRows = unitMatches.map((match) => ({
    number: Number(match[1]),
    titleRaw: (match[2] ?? "").trim(),
    index: match.index ?? 0,
  }));
  for (const unit of unitRows) {
    let moduleIndex = moduleRows.length ? 0 : 0;
    for (let index = 0; index < moduleRows.length; index += 1) {
      if (moduleRows[index].index <= unit.index) moduleIndex = index;
    }
    modules[moduleIndex].units.push({
      number: unit.number,
      title: unit.titleRaw ? sentenceCase(unit.titleRaw) : `Unit ${unit.number}`,
      sourcePages: [],
    });
  }
  return { modules, inferred: !unitMatches.length };
}

export function detectSummaryStructure(text: string, courseTitle: string): RawStructure {
  return parseSummaryStructure(text) ?? {
    inferred: true,
    modules: [{ title: "Module 1", position: 0, units: [{ number: 1, title: sentenceCase(courseTitle), sourcePages: [] }] }],
  };
}

function structureHasUnits(structure: RawStructure) {
  return structure.modules.some((module) => module.units.length > 0);
}

function splitText(text: string, size: number) {
  const chunks: string[] = [];
  for (let offset = 0; offset < text.length; offset += size) {
    chunks.push(text.slice(offset, offset + size));
  }
  return chunks;
}

function normalizedTitle(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function mergeSummaryStructures(structures: RawStructure[]): RawStructure {
  const modules: RawStructure["modules"] = [];
  const moduleByTitle = new Map<string, RawStructure["modules"][number]>();
  let inferred = false;
  for (const structure of structures) {
    inferred ||= structure.inferred;
    for (const row of structure.modules) {
      const title = sentenceCase(row.title);
      const key = normalizedTitle(title);
      let merged = moduleByTitle.get(key);
      if (!merged) {
        merged = { title, position: modules.length, units: [] };
        modules.push(merged);
        moduleByTitle.set(key, merged);
      }
      for (const unit of row.units) {
        const unitKey = `${unit.number}:${normalizedTitle(unit.title)}`;
        const existing = merged.units.find((item) => `${item.number}:${normalizedTitle(item.title)}` === unitKey);
        if (existing) {
          existing.sourcePages = [...new Set([...existing.sourcePages, ...unit.sourcePages])].sort((a, b) => a - b);
        } else {
          merged.units.push({
            ...unit,
            sourcePages: [...new Set(unit.sourcePages)].sort((a, b) => a - b),
          });
        }
      }
    }
  }
  return { modules, inferred };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isModuleUnitResponse(value: unknown): value is AiStructureResponse {
  if (!isRecord(value) || !Array.isArray(value.modules)) return false;
  return value.modules.every((module) => {
    if (!isRecord(module) || typeof module.title !== "string" || !Array.isArray(module.units)) return false;
    return module.units.every((unit) => isRecord(unit) && typeof unit.title === "string");
  });
}

function parseAiStructure(value: unknown): RawStructure | null {
  if (!isModuleUnitResponse(value)) return null;
  const modules = value.modules.flatMap((module, index) => {
    const title = typeof module.title === "string" ? sentenceCase(module.title) : "";
    if (!title) return [];
    const units = module.units.flatMap((unit, unitIndex) => {
      const unitTitle = typeof unit.title === "string" ? sentenceCase(unit.title) : "";
      if (!unitTitle) return [];
      const number = typeof unit.number === "number" && Number.isInteger(unit.number) ? unit.number : unitIndex + 1;
      const sourcePages = Array.isArray(unit.sourcePages)
        ? unit.sourcePages.filter((page): page is number => typeof page === "number" && Number.isInteger(page) && page > 0)
        : [];
      return [{ number, title: unitTitle, sourcePages }];
    });
    const position = typeof module.position === "number" && Number.isInteger(module.position) ? module.position : index;
    return [{ title, position, units }];
  });
  return modules.length ? { modules, inferred: true } : null;
}

async function extractStructureWithAi(
  text: string,
  course: { code: string; title: string },
  pdfMedia?: SummaryPdfMedia,
) {
  const result = await generateAIResponse({
    failureContext: { source: "admin", feature: "summary_generation", courseCode: course.code },
    jsonMode: true,
    maxOutputTokens: 3000,
    validateJson: isModuleUnitResponse,
    ...(pdfMedia ? { media: [pdfMedia] } : {}),
    systemPrompt: "Extract course structure from the supplied textbook text or PDF. Use only explicit module and unit headings; do not invent, combine or rename them.",
    userPrompt: [
      `Extract the modules and units for ${course.code} — ${course.title}.`,
      "Return only this JSON shape: {\"modules\":[{\"title\":\"Module title\",\"position\":0,\"units\":[{\"number\":1,\"title\":\"Unit title\",\"sourcePages\":[]}]}]}.",
      "Use an empty modules array when no module or unit headings are present. Include page numbers only when they are visible in the supplied text or PDF.",
      text ? `<textbook_pages>\n${text}\n</textbook_pages>` : "The PDF has no selectable text; inspect the attached PDF for its module and unit headings.",
    ].join("\n\n"),
  });
  return parseAiStructure(JSON.parse(result.text));
}

async function loadScannedPdfMedia(courseId: string, kind: MaterialType, courseCode: string): Promise<SummaryPdfMedia> {
  const signedUrl = await createSignedCoursePdfUrl(courseId, kind);
  const response = await fetch(signedUrl, { cache: "no-store", signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`Storage returned HTTP ${response.status} while loading the scanned PDF.`);
  if (!(response.headers.get("content-type")?.toLowerCase() ?? "").includes("application/pdf")) {
    throw new Error("The stored file is not a PDF.");
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_RAW_PDF_BYTES) {
    throw new Error("Scanned PDF exceeds the 5 MB Gemini fallback limit.");
  }
  if (!response.body) throw new Error("Storage returned an empty PDF response.");

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_RAW_PDF_BYTES) {
        await reader.cancel();
        throw new Error("Scanned PDF exceeds the 5 MB Gemini fallback limit.");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new Error("The stored file is not a valid PDF.");
  }
  return {
    mimeType: "application/pdf",
    data: Buffer.from(bytes).toString("base64"),
    byteLength,
    fileName: `${courseCode}-${kind}.pdf`,
  };
}

function unitSourceText(
  chunks: { index: number; pageStart: number; pageEnd: number; text: string }[],
  moduleTitle: string,
  unit: RawStructure["modules"][number]["units"][number],
) {
  const searchTerms = [...new Set(`${moduleTitle} ${unit.title}`.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])]
    .filter((term) => !new Set(["module", "unit", "the", "and", "for", "with", "from"]).has(term));
  const ranked = chunks
    .filter((chunk) => chunk.text.trim())
    .map((chunk) => ({
      chunk,
      score: searchTerms.reduce((score, term) => score + Number(chunk.text.toLowerCase().includes(term)), 0),
    }));
  const pageMatches = unit.sourcePages.length
    ? ranked.filter(({ chunk }) => unit.sourcePages.includes(chunk.pageStart) || unit.sourcePages.includes(chunk.pageEnd))
    : [];
  const candidates = pageMatches.length
    ? pageMatches
    : ranked.some(({ score }) => score > 0)
      ? ranked.filter(({ score }) => score > 0).sort((left, right) => right.score - left.score || left.chunk.index - right.chunk.index)
      : ranked;

  let remaining = STRUCTURE_TEXT_CHARS;
  const selected: { index: number; text: string }[] = [];
  for (const { chunk } of candidates) {
    if (remaining <= 0) break;
    const pageLabel = `[page ${chunk.pageStart}${chunk.pageEnd === chunk.pageStart ? "" : `-${chunk.pageEnd}`}]\n`;
    const section = `${pageLabel}${chunk.text.slice(0, Math.max(0, remaining - pageLabel.length))}`;
    if (section.length <= pageLabel.length) continue;
    selected.push({ index: chunk.index, text: section });
    remaining -= section.length + 2;
  }
  return selected.sort((left, right) => left.index - right.index).map(({ text }) => text).join("\n\n");
}

function validateBlocks(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const row = value as { blocks?: unknown };
  return Array.isArray(row.blocks) && row.blocks.length > 0;
}

export function summaryFileHash(chunks: { text: string; pageStart: number; pageEnd: number }[]) {
  const hash = crypto.createHash("sha256");
  for (const chunk of chunks) hash.update(`${chunk.pageStart}:${chunk.pageEnd}:${chunk.text}\n`);
  return hash.digest("hex");
}

export async function findSummarySource(
  courseId: mongoose.Types.ObjectId,
  course: { materialPdfUrl?: string | null; summaryPdfUrl?: string | null },
  expectedFileHash?: string,
) {
  const sources = [
    { kind: "material" as const, sourceUrl: course.materialPdfUrl },
    { kind: "summary" as const, sourceUrl: course.summaryPdfUrl },
  ].filter((source): source is { kind: MaterialType; sourceUrl: string } => Boolean(source.sourceUrl));
  const candidates = await Promise.all(sources.map(async ({ kind, sourceUrl }) => {
    const [chunks, extractionJob] = await Promise.all([
      CourseMaterialChunk.find({ courseId, kind, sourceUrl }).select("index text pageStart pageEnd").sort({ index: 1 }).lean(),
      CourseMaterialJob.findOne({ courseId, kind, sourceUrl }).select("status fileHash").lean(),
    ]);
    return {
      kind,
      sourceUrl,
      chunks,
      extractionJob,
      fileHash: extractionJob?.fileHash || (chunks.length ? summaryFileHash(chunks) : null),
    };
  }));
  if (expectedFileHash) return candidates.find((candidate) => candidate.fileHash === expectedFileHash) ?? null;
  return candidates.find((candidate) => candidate.chunks.length)
    ?? candidates.find((candidate) => candidate.extractionJob?.status === "no_text" && candidate.fileHash)
    ?? candidates[0]
    ?? null;
}

export async function queueSummaryBatch(
  courseId: string,
  fileHash: string,
  options: { restartExisting?: boolean } = {},
) {
  const id = objectIdOrNull(courseId);
  if (!id) throw new Error("Invalid course ID.");
  await connectToDatabase();
  const now = new Date();
  let batch = options.restartExisting
    ? await SummaryBatch.findOneAndUpdate(
      { courseId: id, fileHash, status: { $in: ["failed", "ready_for_review", "approved"] } },
      {
        $set: {
          status: "queued",
          counts: { modules: 0, units: 0, needsReview: 0 },
          error: null,
          attempts: [],
          progress: { processedUnits: 0, totalUnits: 0 },
          aiProvider: null,
          aiPriority: null,
          notifiedAdminAt: null,
          updatedAt: now,
        },
        $unset: { errorMessage: "" },
      },
      { new: true, strict: false },
    )
    : null;
  if (!batch) {
    batch = await SummaryBatch.findOneAndUpdate(
      { courseId: id, fileHash },
      { $setOnInsert: { courseId: id, fileHash, status: "queued", counts: { modules: 0, units: 0, needsReview: 0 }, createdAt: now }, $set: { updatedAt: now } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }
  if (batch.status !== "queued") return batch;
  void processSummaryBatch(id.toString(), fileHash).catch((error) => {
    console.error(`[summary-batch] Queued batch failed (${error instanceof Error ? error.name : "unknown"}).`);
  });
  return batch;
}

export async function processSummaryBatch(courseId: string, fileHash: string) {
  await connectToDatabase();
  const id = objectIdOrNull(courseId);
  if (!id) throw new Error("Invalid course ID.");
  const batch = await SummaryBatch.findOneAndUpdate(
    { courseId: id, fileHash, status: { $in: ["queued", "failed"] } },
    { $set: { status: "processing", error: null, updatedAt: new Date(), progress: { processedUnits: 0, totalUnits: 0 } } },
    { new: true },
  );
  if (!batch) return SummaryBatch.findOne({ courseId: id, fileHash }).lean();
  try {
    const course = await Course.findById(id).select("code title materialPdfUrl summaryPdfUrl").lean();
    if (!course) throw new Error("Course not found.");
    const source = await findSummarySource(id, course, fileHash);
    if (!source) throw new Error("The course PDF changed since this summary generation was queued.");
    const { kind, chunks, extractionJob } = source;
    const rawPdfMedia = !chunks.length
      && extractionJob?.status === "no_text"
      && extractionJob.fileHash === fileHash
      ? await loadScannedPdfMedia(id.toString(), kind, course.code)
      : undefined;
    if (!chunks.length && !rawPdfMedia) {
      throw new Error("No extracted course PDF text is available. Raw PDF fallback is only enabled for scanned PDFs with a completed no-text extraction.");
    }
    const sourceText = chunks.map((chunk) => `[page ${chunk.pageStart}${chunk.pageEnd === chunk.pageStart ? "" : `-${chunk.pageEnd}`}]\n${chunk.text}`).join("\n\n").slice(0, 240000);
    const cleanedText = cleanSourceText(sourceText);
    const structureParts: RawStructure[] = [];
    const firstText = cleanedText.slice(0, STRUCTURE_TEXT_CHARS);
    const firstLocalStructure = parseSummaryStructure(firstText);
    if (firstLocalStructure) structureParts.push(firstLocalStructure);
    if (!firstLocalStructure || !structureHasUnits(firstLocalStructure)) {
      try {
        const aiStructure = await extractStructureWithAi(firstText, course, rawPdfMedia);
        if (aiStructure) structureParts.push(aiStructure);
      } catch (error) {
        console.warn(`[summary-batch] First structure extraction failed: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    if (!structureParts.some(structureHasUnits)) {
      const remainingChunks = splitText(cleanedText.slice(STRUCTURE_TEXT_CHARS), STRUCTURE_TEXT_CHARS);
      for (const textChunk of remainingChunks) {
        const localStructure = parseSummaryStructure(textChunk);
        if (localStructure) structureParts.push(localStructure);
        if (!localStructure || !structureHasUnits(localStructure)) {
          try {
            const aiStructure = await extractStructureWithAi(textChunk, course);
            if (aiStructure) structureParts.push(aiStructure);
          } catch (error) {
            console.warn(`[summary-batch] Chunk structure extraction failed: ${error instanceof Error ? error.message : "unknown error"}`);
          }
        }
      }
    }
    let structure = mergeSummaryStructures(structureParts);
    if (!structureHasUnits(structure)) structure = detectSummaryStructure("", course.title);
    const needsReview: { reason: string; page: number }[] = structure.inferred ? [{ reason: "structure inferred", page: 1 }] : [];
    let totalUnits = structure.modules.reduce((count, moduleRow) => count + moduleRow.units.length, 0);
    if (!totalUnits) {
      structure.modules = [{ title: "Module 1", position: 0, units: [{ number: 1, title: "Unit 1", sourcePages: [] }] }];
      totalUnits = 1;
    }

    await SummaryBatch.updateOne({ _id: batch._id }, { $set: { progress: { processedUnits: 0, totalUnits } } });

    let processedUnits = 0;
    for (const moduleRow of structure.modules) {
      const existingModule = await Module.findOne({
        courseId: id,
        $or: [{ title: { $regex: `^${moduleRow.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }, { position: moduleRow.position }],
      });
      let savedModule = existingModule;
      if (savedModule?.status === "published") {
        await savedModule.updateOne({ title: savedModule.title, status: "published" });
      } else if (savedModule) {
        await savedModule.updateOne({ title: moduleRow.title, position: moduleRow.position, status: "draft", source: "ai", sourceFileHash: fileHash, generatedAt: new Date() });
      } else {
        savedModule = await Module.create({ courseId: id, title: moduleRow.title, position: moduleRow.position, status: "draft", source: "ai", sourceFileHash: fileHash, generatedAt: new Date() });
      }

      for (const unitRow of moduleRow.units) {
        const unitSource = unitSourceText(chunks, moduleRow.title, unitRow);
        const result = await generateAIResponse({
          failureContext: { source: "admin", feature: "summary_generation", courseCode: course.code },
          jsonMode: true,
          maxOutputTokens: 9000,
          validateJson: validateBlocks,
          ...(rawPdfMedia ? { media: [rawPdfMedia] } : {}),
          systemPrompt: "Create accurate summary blocks from the supplied textbook text or attached PDF. Return JSON only. Never include contents, objectives, assignments or references.",
          userPrompt: [
            `Create the summary for ${course.code} ${course.title}, module "${moduleRow.title}", unit "${unitRow.title}".`,
            "Use exactly this JSON shape: {\"blocks\":[...]}.",
            "The first block must be definitions when any terms are defined. Then use section, formula, table, compare, steps, callout, list blocks, and end with recap (4 to 8 items).",
            "Preserve exact formulas, numeric table values, conditions and worked-example numbers. Do not invent facts. Add no commentary.",
            unitSource
              ? `<textbook_pages>\n${unitSource}\n</textbook_pages>`
              : "The PDF has no selectable text; use the attached PDF and focus only on the requested module and unit.",
          ].join("\n\n"),
        });
        const parsed = JSON.parse(result.text) as { blocks?: unknown };
        const blocks = sanitizeSummaryBlocks(parsed.blocks);
        if (!blocks.length) throw new Error(`AI returned no summary blocks for ${unitRow.title}.`);
        const coverage = {
          headingsFound: blocks.filter((block) => block.type === "section").length,
          headingsTotal: Math.max(1, (unitSource.match(/(?:^|\n)\s*\d+(?:\.\d+)*\s+[A-Z]/g) ?? []).length),
          termsFound: blocks.find((block) => block.type === "definitions")?.items.length ?? 0,
          termsTotal: (unitSource.match(/\b(?:is|means|refers to)\b/gi) ?? []).length,
          tablesOk: !unitSource.includes("|") || blocks.some((block) => block.type === "table"),
          formulasOk: !/[=÷Σ]/.test(unitSource) || blocks.some((block) => block.type === "formula"),
        };
        if (coverage.termsTotal > coverage.termsFound) needsReview.push({ reason: "low coverage: terms", page: 1 });
        if (coverage.headingsTotal > coverage.headingsFound) needsReview.push({ reason: "low coverage: headings", page: 1 });
        if (/marginal utility[\s\S]{0,120}70/i.test(unitSource) && /change in total utility[\s\S]{0,120}80/i.test(unitSource)) {
          needsReview.push({ reason: "Table value inconsistency: marginal utility 70 differs from the ΔTU change of 80; source value preserved.", page: 1 });
        }

        const existingUnit = await Summary.findOne({
          moduleId: savedModule._id,
          $or: [{ title: { $regex: `^${unitRow.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }],
        });
        const draftData = {
          title: unitRow.title,
          content: blocks.map((block) => block.type === "section" ? `${block.heading}\n${block.body}` : "").filter(Boolean).join("\n\n"),
          blocks,
          status: "draft" as const,
          source: "ai" as const,
          aiProvider: result.provider,
          aiPriority: result.priority,
          generatedAt: new Date(),
          sourceFileHash: fileHash,
          sourcePages: unitRow.sourcePages,
          coverage,
          needsReview: needsReview.filter((item) => item.page > 0),
        };
        if (existingUnit?.status === "published") {
          await existingUnit.updateOne({ pendingRevision: draftData, sourceFileHash: fileHash, updatedAt: new Date() });
        } else if (existingUnit) {
          await existingUnit.updateOne(draftData);
        } else {
          await Summary.create({ moduleId: savedModule._id, ...draftData });
        }
        processedUnits += 1;
        await SummaryBatch.updateOne({ _id: batch._id }, { $set: { progress: { processedUnits, totalUnits }, aiProvider: result.provider, aiPriority: result.priority, attempts: result.attempts } });
      }
    }

    const countNeedsReview = needsReview.length;
    const batchUpdated = await SummaryBatch.findByIdAndUpdate(batch._id, {
      $set: {
        status: "ready_for_review",
        counts: { modules: structure.modules.length, units: totalUnits, needsReview: countNeedsReview },
        needsReview,
        notifiedAdminAt: new Date(),
        updatedAt: new Date(),
        progress: { processedUnits: totalUnits, totalUnits },
      },
    }, { new: true }).lean();
    await createNotification("summary-generation", {
      recipientType: "admin",
      recipientId: null,
      type: "summary_ready",
      title: "Summary ready for review",
      message: `${course.code} summary is ready for your review: ${structure.modules.length} modules, ${totalUnits} units (${countNeedsReview} need review)`,
      link: `/admin/summaries?course=${id.toString()}&filter=needs-review`,
      meta: { courseId: id.toString(), courseCode: course.code, batchId: batchUpdated?._id?.toString?.() },
    });
    return batchUpdated;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Summary generation failed.";
    console.error(`[summary-batch] Course ${courseId} failed: ${message}`);
    return SummaryBatch.findByIdAndUpdate(batch._id, { $set: { status: "failed", error: message.slice(0, 500), updatedAt: new Date() } }, { new: true }).lean();
  }
}
