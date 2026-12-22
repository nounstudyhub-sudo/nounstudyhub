import "server-only";
import crypto from "node:crypto";
import { getDocument } from "@/lib/pdfjs";
import { Course, CourseMaterialChunk, CourseMaterialJob, objectIdOrNull } from "@/db/models";
import { type MaterialType } from "@/lib/course-storage";

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_PDF_PAGES = 500;
const MAX_EXTRACTED_CHARS = 240_000;
const MAX_CHUNK_CHARS = 2_000;
const MAX_CHUNKS = 160;

function fieldFor(kind: MaterialType) {
  return kind === "material" ? "materialPdfUrl" : "summaryPdfUrl";
}

async function downloadCoursePdf(courseId: string, kind: MaterialType) {
  const rawUrl = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !serviceKey) throw Object.assign(new Error("Supabase Storage is not configured on the server."), { code: "STORAGE_CONFIG" });
  const storageUrl = new URL(rawUrl);
  if (storageUrl.protocol !== "https:" && storageUrl.hostname !== "localhost") {
    throw Object.assign(new Error("Supabase Storage URL must use HTTPS."), { code: "STORAGE_URL" });
  }
  const path = `${courseId}/${kind}.pdf`;
  const objectUrl = new URL(`/storage/v1/object/authenticated/study-materials/${path}`, storageUrl.origin);
  const response = await fetch(objectUrl, {
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw Object.assign(new Error(`Storage returned HTTP ${response.status} while reading the PDF.`), {
      code: `HTTP_${response.status}`,
      status: response.status,
    });
  }
  if (!response.body) throw Object.assign(new Error("Storage returned an empty PDF response."), { code: "EMPTY_RESPONSE" });
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > 50 * 1024 * 1024) throw Object.assign(new Error("PDF exceeds the 50 MB upload limit."), { code: "PDF_TOO_LARGE" });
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
  return data;
}

async function extractPdf(courseId: string, kind: MaterialType) {
  const data = await downloadCoursePdf(courseId, kind);
  if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") {
    throw Object.assign(new Error("The stored file is not a valid PDF."), { code: "INVALID_PDF" });
  }
  const pdf = await getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  try {
    const chunks: { index: number; pageStart: number; pageEnd: number; text: string }[] = [];
    let extractedChars = 0;
    let wordCount = 0;
    let pagesProcessed = 0;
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
      pagesProcessed = pageNumber;
      if (!text) continue;
      extractedChars += text.length;
      wordCount += text.split(/\s+/).filter(Boolean).length;
      let start = 0;
      while (start < text.length && chunks.length < MAX_CHUNKS) {
        const end = Math.min(start + MAX_CHUNK_CHARS, text.length);
        const chunk = text.slice(start, end).trim();
        if (chunk) chunks.push({ index: chunks.length, pageStart: pageNumber, pageEnd: pageNumber, text: chunk });
        if (end >= text.length) break;
        start = end;
      }
    }
    const fileHash = crypto.createHash("sha256").update(data).digest("hex");
    return { pageCount: pdf.numPages, pagesProcessed, pagesTotal: pdf.numPages, wordCount, extractedChars, chunks, fileHash };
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
    { $set: { sourceUrl, status: "queued", extractionStatus: "queued", extractionStage: "downloading", attempts: 0, pageCount: 0, pagesProcessed: 0, pagesTotal: 0, wordCount: 0, extractedChars: 0, chunkCount: 0, error: null, errorCode: null, errorMessage: null, errorDetail: null, startedAt: null, completedAt: null, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  void processCourseMaterialExtraction(job._id.toString()).catch((error: unknown) => {
    console.error(`[study-materials] Extraction worker failed for course ${courseId}, file ${kind}.`, error instanceof Error ? error.message : error);
  });
  return job;
}

export async function processCourseMaterialExtraction(jobId: string) {
  const id = objectIdOrNull(jobId);
  if (!id) throw new Error("Invalid job ID.");
  const now = new Date();
  const job = await CourseMaterialJob.findOneAndUpdate(
    { _id: id, status: { $in: ["pending", "queued"] } },
    { $set: { status: "processing", extractionStatus: "processing", extractionStage: "downloading", error: null, errorCode: null, errorMessage: null, errorDetail: null, startedAt: now, updatedAt: now }, $inc: { attempts: 1 } },
    { new: true },
  ).lean();
  if (!job) return CourseMaterialJob.findById(id).lean();
  try {
    const course = await Course.findById(job.courseId).select("materialPdfUrl summaryPdfUrl").lean();
    if (!course || course[fieldFor(job.kind as MaterialType)] !== job.sourceUrl) throw new Error("The course PDF changed before extraction started.");
    let extracted: Awaited<ReturnType<typeof extractPdf>> | null = null;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await CourseMaterialJob.findByIdAndUpdate(id, {
        $set: { extractionStage: "downloading", updatedAt: new Date(), attempts: (job.attempts ?? 0) + attempt - 1 },
      });
      try {
        extracted = await extractPdf(job.courseId.toString(), job.kind as MaterialType);
        break;
      } catch (error) {
        lastError = error;
        const status = typeof error === "object" && error && "status" in error ? Number((error as { status?: unknown }).status) : 0;
        const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
        const isNetwork = code === "STORAGE_CONFIG" || code === "STORAGE_URL" || code === "EMPTY_RESPONSE"
          || (error instanceof Error && /(fetch|network|timeout|ECONN|ENOTFOUND|ETIMEDOUT|UND_ERR)/i.test(`${error.message} ${code}`));
        const retryable = isNetwork || (status >= 500 && status <= 599);
        console.error("[study-materials] PDF extraction download failed.", {
          courseId: job.courseId.toString(),
          filePath: `${job.courseId.toString()}/${job.kind}.pdf`,
          attempt,
          errorCode: code || (error instanceof Error ? error.name : "UNKNOWN"),
          httpStatus: status || undefined,
          error: error instanceof Error ? error.message : String(error),
          cause: error instanceof Error && "cause" in error ? (error as Error & { cause?: unknown }).cause : undefined,
        });
        if (!retryable || attempt === 3) break;
        await CourseMaterialJob.findByIdAndUpdate(id, { $set: { extractionStage: "downloading", updatedAt: new Date() } });
        await new Promise((resolve) => setTimeout(resolve, [1000, 3000, 9000][attempt - 1]));
      }
    }
    if (!extracted) throw lastError instanceof Error ? lastError : new Error("PDF text extraction failed.");
    await CourseMaterialJob.findByIdAndUpdate(id, {
      $set: {
        extractionStage: "reading",
        pagesProcessed: 0,
        pagesTotal: extracted.pagesTotal,
        updatedAt: new Date(),
      },
    });
    await CourseMaterialChunk.deleteMany({ courseId: job.courseId, kind: job.kind });
    await CourseMaterialJob.findByIdAndUpdate(id, {
      $set: { extractionStage: "cleaning", pagesProcessed: extracted.pagesProcessed, pagesTotal: extracted.pagesTotal, wordCount: extracted.wordCount, updatedAt: new Date() },
    });
    if (extracted.chunks.length) {
      await CourseMaterialJob.findByIdAndUpdate(id, { $set: { extractionStage: "indexing", updatedAt: new Date() } });
      await CourseMaterialChunk.insertMany(extracted.chunks.map((chunk) => ({
        courseId: job.courseId,
        kind: job.kind,
        sourceUrl: job.sourceUrl,
        ...chunk,
      })), { ordered: true });
    }
    const completed = await CourseMaterialJob.findByIdAndUpdate(id, {
      $set: {
        status: extracted.chunks.length ? "complete" : "no_text",
        extractionStatus: extracted.chunks.length ? "done" : "failed",
        extractionStage: "indexing",
        fileHash: extracted.fileHash,
        pageCount: extracted.pageCount,
        pagesProcessed: extracted.pagesProcessed,
        pagesTotal: extracted.pagesTotal,
        wordCount: extracted.wordCount,
        extractedChars: extracted.extractedChars,
        chunkCount: extracted.chunks.length,
        error: extracted.chunks.length ? null : "No selectable text was found. Scanned PDFs require OCR.",
        errorCode: extracted.chunks.length ? null : "NO_TEXT",
        errorMessage: extracted.chunks.length ? null : "This PDF has no selectable text (it may be scanned).",
        errorDetail: extracted.chunks.length ? null : "The PDF opened successfully, but no text items were returned by PDF.js.",
        completedAt: new Date(),
        updatedAt: new Date(),
      },
    }, { new: true }).lean();
    if (completed && job.kind === "material" && extracted.chunks.length) {
      void import("./summary-batch-jobs")
        .then(({ queueSummaryBatch }) => queueSummaryBatch(job.courseId.toString(), extracted.fileHash))
        .catch((error: unknown) => console.error(`[summary-batch] Could not queue course ${job.courseId.toString()} (${error instanceof Error ? error.name : "unknown"}).`));
    }
    return completed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF text extraction failed.";
    const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status?: unknown }).status) : 0;
    let errorCode = code || (status ? `HTTP_${status}` : error instanceof Error ? error.name : "EXTRACTION_FAILED");
    let humanMessage = "We couldn't read the file from storage. Try again in a moment.";
    if (status === 403 || status === 404 || /403|404|access/i.test(errorCode)) {
      humanMessage = "The file can't be accessed. Re-upload the PDF.";
    } else if (/NO_TEXT/i.test(errorCode)) {
      humanMessage = "This PDF has no selectable text (it may be scanned).";
    } else if (/INVALID_PDF|corrupt|InvalidPDFException/i.test(`${errorCode} ${message}`)) {
      humanMessage = "This PDF could not be opened.";
      errorCode = "CORRUPT_PDF";
    }
    console.error("[study-materials] PDF extraction failed.", {
      courseId: job.courseId.toString(),
      filePath: `${job.courseId.toString()}/${job.kind}.pdf`,
      attempt: job.attempts,
      errorCode,
      httpStatus: status || undefined,
      error: message,
      cause: error instanceof Error && "cause" in error ? (error as Error & { cause?: unknown }).cause : undefined,
    });
    return CourseMaterialJob.findByIdAndUpdate(id, {
      $set: {
        status: "failed",
        extractionStatus: "failed",
        extractionStage: "downloading",
        errorCode,
        errorMessage: humanMessage,
        errorDetail: message.slice(0, 2000),
        error: humanMessage,
        completedAt: new Date(),
        updatedAt: new Date(),
      },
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
