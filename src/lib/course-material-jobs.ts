import "server-only";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { Course, CourseMaterialChunk, CourseMaterialJob, objectIdOrNull } from "@/db/models";
import { createSignedCoursePdfUrl, type MaterialType } from "@/lib/course-storage";

const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PAGES = 100;
const MAX_EXTRACTED_CHARS = 240_000;
const MAX_CHUNK_CHARS = 2_000;
const MAX_CHUNKS = 160;

function fieldFor(kind: MaterialType) {
  return kind === "material" ? "materialPdfUrl" : "summaryPdfUrl";
}

async function extractPdf(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`Storage returned HTTP ${response.status} while reading the PDF.`);
  if (!(response.headers.get("content-type")?.toLowerCase() ?? "").includes("application/pdf")) throw new Error("The stored file is not a PDF.");
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_PDF_BYTES) throw new Error("PDF exceeds the 5 MB extraction limit.");
  if (!response.body) throw new Error("Storage returned an empty PDF response.");
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PDF_BYTES) {
        await reader.cancel();
        throw new Error("PDF exceeds the 5 MB extraction limit.");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.byteLength;
  }
  if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") throw new Error("The stored file is not a valid PDF.");
  const pdf = await getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  try {
    const chunks: { index: number; pageStart: number; pageEnd: number; text: string }[] = [];
    let extractedChars = 0;
    const pageLimit = Math.min(pdf.numPages, MAX_PDF_PAGES);
    for (let pageNumber = 1; pageNumber <= pageLimit && extractedChars < MAX_EXTRACTED_CHARS && chunks.length < MAX_CHUNKS; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .flatMap((item) => "str" in item && typeof item.str === "string" ? [item.str] : [])
        .join(" ")
        .replace(/\u0000/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, Math.max(0, MAX_EXTRACTED_CHARS - extractedChars));
      if (!text) continue;
      extractedChars += text.length;
      let start = 0;
      while (start < text.length && chunks.length < MAX_CHUNKS) {
        const end = Math.min(start + MAX_CHUNK_CHARS, text.length);
        const chunk = text.slice(start, end).trim();
        if (chunk) chunks.push({ index: chunks.length, pageStart: pageNumber, pageEnd: pageNumber, text: chunk });
        if (end >= text.length) break;
        start = end;
      }
    }
    return { pageCount: pageLimit, extractedChars, chunks };
  } finally {
    await pdf.destroy();
  }
}

export async function queueCourseMaterialExtraction(courseId: string, kind: MaterialType, sourceUrl: string) {
  const id = objectIdOrNull(courseId);
  if (!id) throw new Error("Invalid course ID.");
  const now = new Date();
  const job = await CourseMaterialJob.findOneAndUpdate(
    { courseId: id, kind },
    { $set: { sourceUrl, status: "pending", attempts: 0, pageCount: 0, extractedChars: 0, chunkCount: 0, error: null, startedAt: null, completedAt: null, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return processCourseMaterialExtraction(job._id.toString());
}

export async function processCourseMaterialExtraction(jobId: string) {
  const id = objectIdOrNull(jobId);
  if (!id) throw new Error("Invalid job ID.");
  const now = new Date();
  const job = await CourseMaterialJob.findOneAndUpdate(
    { _id: id, status: "pending" },
    { $set: { status: "processing", error: null, startedAt: now, updatedAt: now }, $inc: { attempts: 1 } },
    { new: true },
  ).lean();
  if (!job) return CourseMaterialJob.findById(id).lean();
  try {
    const course = await Course.findById(job.courseId).select("materialPdfUrl summaryPdfUrl").lean();
    if (!course || course[fieldFor(job.kind as MaterialType)] !== job.sourceUrl) throw new Error("The course PDF changed before extraction started.");
    const signedUrl = await createSignedCoursePdfUrl(job.courseId.toString(), job.kind as MaterialType);
    const extracted = await extractPdf(signedUrl.toString());
    await CourseMaterialChunk.deleteMany({ courseId: job.courseId, kind: job.kind });
    if (extracted.chunks.length) {
      await CourseMaterialChunk.insertMany(extracted.chunks.map((chunk) => ({
        courseId: job.courseId,
        kind: job.kind,
        sourceUrl: job.sourceUrl,
        ...chunk,
      })), { ordered: true });
    }
    return CourseMaterialJob.findByIdAndUpdate(id, {
      $set: {
        status: extracted.chunks.length ? "complete" : "no_text",
        pageCount: extracted.pageCount,
        extractedChars: extracted.extractedChars,
        chunkCount: extracted.chunks.length,
        error: extracted.chunks.length ? null : "No selectable text was found. Scanned PDFs require OCR.",
        completedAt: new Date(),
        updatedAt: new Date(),
      },
    }, { new: true }).lean();
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF text extraction failed.";
    return CourseMaterialJob.findByIdAndUpdate(id, {
      $set: { status: "failed", error: message.slice(0, 300), completedAt: new Date(), updatedAt: new Date() },
    }, { new: true }).lean();
  }
}

export async function retryCourseMaterialExtraction(courseId: string, kind: MaterialType) {
  const id = objectIdOrNull(courseId);
  if (!id) throw new Error("Invalid course ID.");
  const course = await Course.findById(id).select("materialPdfUrl summaryPdfUrl").lean();
  const sourceUrl = course?.[fieldFor(kind)];
  if (!sourceUrl) throw new Error("Upload a PDF before retrying extraction.");
  return queueCourseMaterialExtraction(courseId, kind, sourceUrl);
}

export async function getRelevantCourseMaterialChunks(courseId: string, topic: string, limit = 8) {
  const id = objectIdOrNull(courseId);
  if (!id) return [];
  const course = await Course.findById(id).select("materialPdfUrl summaryPdfUrl").lean();
  if (!course) return [];
  const terms = [...new Set(topic.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])].slice(0, 20);
  if (!terms.length) return [];
  const kinds: MaterialType[] = ["summary", "material"];
  const found = await Promise.all(kinds.map(async (kind) => {
    const sourceUrl = course[fieldFor(kind)];
    if (!sourceUrl) return [];
    return CourseMaterialChunk.find({ courseId: id, kind, sourceUrl, $text: { $search: terms.join(" ") } })
      .select("kind index pageStart pageEnd text")
      .sort({ score: { $meta: "textScore" } })
      .limit(limit)
      .lean();
  }));
  return [...found[0], ...found[1]].slice(0, limit);
}
