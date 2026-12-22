import { connectToDatabase } from "@/db";
import { AiSummaryJob, Course, CourseMaterialChunk, CourseMaterialJob, objectIdOrNull, withId } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { queueCourseMaterialExtraction } from "@/lib/course-material-jobs";
import { createSignedCoursePdfUrl } from "@/lib/course-storage";
import crypto from "node:crypto";

export const dynamic = "force-dynamic";

const BUCKET = "study-materials";
type MaterialType = "material" | "summary";
const jsonHeaders = { "Cache-Control": "no-store" };

function isMaterialType(value: unknown): value is MaterialType {
  return value === "material" || value === "summary";
}

function fieldForType(type: MaterialType) {
  return type === "material" ? "materialPdfUrl" : "summaryPdfUrl";
}

function storageConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !serviceKey) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost") return null;
    return { url: url.origin, serviceKey };
  } catch {
    return null;
  }
}

function objectPath(courseId: string, type: MaterialType) {
  return `${courseId}/${type}.pdf`;
}

function publicPdfUrl(storageUrl: string, courseId: string, type: MaterialType) {
  return `${storageUrl}/storage/v1/object/public/${BUCKET}/${objectPath(courseId, type)}`;
}

async function authorize() {
  try {
    await requireAdmin();
    return null;
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return Response.json({ error: "Admin access required." }, { status: 401 });
    }
    if (error instanceof Error && error.message === "FORBIDDEN") {
      return Response.json({ error: "Admin access required." }, { status: 403 });
    }
    console.error("[study-materials] Could not verify admin session.", error);
    return Response.json({ error: "Could not verify admin access." }, { status: 503 });
  }
}

async function routeCourseId(params: Promise<{ id: string }>) {
  const { id } = await params;
  return objectIdOrNull(id);
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorize();
  if (authError) return authError;
  try {
    const courseId = await routeCourseId(params);
    if (!courseId) return Response.json({ error: "Invalid course ID." }, { status: 400, headers: jsonHeaders });
    await connectToDatabase();
    const url = new URL(request.url);
    const signedType = url.searchParams.get("type");
    if (signedType === "material" || signedType === "summary") {
      const course = await Course.findById(courseId).select(signedType === "material" ? "materialPdfUrl" : "summaryPdfUrl").lean();
      if (!course) return Response.json({ error: "Course not found." }, { status: 404, headers: jsonHeaders });
      const field = signedType === "material" ? "materialPdfUrl" : "summaryPdfUrl";
      if (!course[field]) return Response.json({ error: "PDF not found." }, { status: 404, headers: jsonHeaders });
      const signedUrl = await createSignedCoursePdfUrl(courseId.toString(), signedType);
      return Response.json({ signedUrl: signedUrl.toString() }, { headers: jsonHeaders });
    }
    const course = await Course.findById(courseId).lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404, headers: jsonHeaders });
    const [extractionJobs, aiSummaryJob] = await Promise.all([
      CourseMaterialJob.find({ courseId }).lean(),
      AiSummaryJob.findOne({ courseId }).lean(),
    ]);
    return Response.json({ course: withId(course), extractionJobs, aiSummaryJob }, { headers: jsonHeaders });
  } catch (error) {
    console.error("[study-materials] Could not load course materials.", error);
    return Response.json({ error: "Could not load course materials." }, { status: 500, headers: jsonHeaders });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorize();
  if (authError) return authError;
  const courseId = await routeCourseId(params);
  if (!courseId) return Response.json({ error: "Invalid course ID." }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (!isMaterialType(body.type)) return Response.json({ error: "Material type must be material or summary." }, { status: 400 });
  if (typeof body.sizeBytes === "number" && (!Number.isFinite(body.sizeBytes) || body.sizeBytes <= 0 || body.sizeBytes > 50 * 1024 * 1024)) {
    return Response.json({ error: "PDF must be 50 MB or smaller." }, { status: 413 });
  }

  const config = storageConfig();
  if (!config) return Response.json({ error: "Supabase Storage is not configured on the server." }, { status: 503 });
  try {
    await connectToDatabase();
    const courseExists = await Course.exists({ _id: courseId });
    if (!courseExists) return Response.json({ error: "Course not found." }, { status: 404 });

    const uploadId = crypto.randomUUID();
    const path = `${courseId.toString()}/tmp/${body.type}-${uploadId}.pdf`;
    const signUrl = new URL(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, config.url);
    const signResponse = await fetch(signUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.serviceKey}`,
        apikey: config.serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ upsert: false }),
      cache: "no-store",
    });
    if (!signResponse.ok) {
      console.error(`[study-materials] Supabase signed upload creation failed (status ${signResponse.status}).`);
      return Response.json({ error: "Could not prepare a secure PDF upload. Check the Supabase bucket configuration." }, { status: 502 });
    }

    const signed = await signResponse.json() as { url?: unknown; signedUrl?: unknown; signedURL?: unknown; token?: unknown };
    const signedPath = [signed.signedUrl, signed.signedURL, signed.url].find((value): value is string => typeof value === "string");
    const token = typeof signed.token === "string" ? signed.token : null;
    if (!signedPath) {
      console.error("[study-materials] Supabase returned no signed upload URL.");
      return Response.json({ error: "Supabase did not return a signed upload URL." }, { status: 502 });
    }

    const uploadUrl = signedPath.startsWith("http")
      ? new URL(signedPath)
      : new URL(signedPath.startsWith("/storage/v1/") ? signedPath : `/storage/v1${signedPath.startsWith("/") ? signedPath : `/${signedPath}`}`, config.url);
    if (uploadUrl.origin !== config.url) {
      console.error("[study-materials] Supabase returned an upload URL on an unexpected host.");
      return Response.json({ error: "Supabase returned an invalid upload URL." }, { status: 502 });
    }
    if (token && !uploadUrl.searchParams.has("token")) uploadUrl.searchParams.set("token", token);
    if (!uploadUrl.searchParams.has("token")) {
      console.error("[study-materials] Supabase returned no signed upload token.");
      return Response.json({ error: "Supabase did not return a signed upload token." }, { status: 502 });
    }

    return Response.json({
      uploadUrl: uploadUrl.toString(),
      publicUrl: `${config.url}/storage/v1/object/public/${BUCKET}/${path}`,
    });
  } catch (error) {
    console.error("[study-materials] Could not create signed upload.", error);
    return Response.json({ error: "Could not prepare a secure PDF upload." }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorize();
  if (authError) return authError;
  const courseId = await routeCourseId(params);
  if (!courseId) return Response.json({ error: "Invalid course ID." }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (!isMaterialType(body.type) || typeof body.url !== "string") {
    return Response.json({ error: "A material type and PDF URL are required." }, { status: 400 });
  }
  const config = storageConfig();
  if (!config) return Response.json({ error: "Supabase Storage is not configured on the server." }, { status: 503 });
  const expectedUrl = new URL(publicPdfUrl(config.url, courseId.toString(), body.type));
  let suppliedUrl: URL;
  try {
    suppliedUrl = new URL(body.url);
  } catch {
    return Response.json({ error: "PDF URL is invalid." }, { status: 400 });
  }
  const tempPrefix = `/storage/v1/object/public/${BUCKET}/${courseId.toString()}/tmp/`;
  if (suppliedUrl.origin !== expectedUrl.origin || !suppliedUrl.pathname.startsWith(tempPrefix) || suppliedUrl.search || suppliedUrl.hash) {
    return Response.json({ error: "PDF URL must point to a temporary file in the study-materials bucket." }, { status: 400 });
  }
  const tempPath = `${courseId.toString()}/tmp/${suppliedUrl.pathname.slice(tempPrefix.length)}`;

  try {
    await connectToDatabase();
    const verifyUrl = new URL(`/storage/v1/object/authenticated/${BUCKET}/${tempPath}`, config.url);
    const verifyResponse = await fetch(verifyUrl, {
      headers: { Authorization: `Bearer ${config.serviceKey}`, apikey: config.serviceKey },
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
    if (!verifyResponse.ok) return Response.json({ error: "The uploaded PDF could not be read from storage." }, { status: 502 });
    const header = new Uint8Array(await verifyResponse.arrayBuffer());
    if (header.byteLength < 5 || new TextDecoder().decode(header.subarray(0, 5)) !== "%PDF-") {
      return Response.json({ error: "The uploaded file is not a valid PDF." }, { status: 400 });
    }
    if (header.byteLength > 50 * 1024 * 1024) {
      return Response.json({ error: "PDF must be 50 MB or smaller." }, { status: 413 });
    }
    const finalPath = objectPath(courseId.toString(), body.type);
    const copyUrl = new URL(`/storage/v1/object/copy/${BUCKET}`, config.url);
    const copyResponse = await fetch(copyUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.serviceKey}`,
        apikey: config.serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sourceKey: tempPath, destinationKey: finalPath }),
      cache: "no-store",
    });
    if (!copyResponse.ok) return Response.json({ error: "Could not finalize the uploaded PDF." }, { status: 502 });
    await fetch(new URL(`/storage/v1/object/${BUCKET}`, config.url), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${config.serviceKey}`, apikey: config.serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: [tempPath] }),
      cache: "no-store",
    }).catch(() => undefined);
    const updated = await Course.findByIdAndUpdate(
      courseId,
      { $set: { [fieldForType(body.type)]: expectedUrl.toString() } },
      { new: true, runValidators: true },
    ).lean();
    if (!updated) return Response.json({ error: "Course not found." }, { status: 404 });
    const extraction = await queueCourseMaterialExtraction(courseId.toString(), body.type, expectedUrl.toString());
    await AiSummaryJob.updateOne(
      { courseId },
      { $set: { status: "pending", sourceMaterialUrl: updated.materialPdfUrl ?? null, sourceSummaryUrl: updated.summaryPdfUrl ?? null, error: null, updatedAt: new Date() } },
      { upsert: true, setDefaultsOnInsert: true },
    );
    return Response.json({ course: withId(updated), extraction });
  } catch (error) {
    console.error("[study-materials] Could not save course PDF URL.", error);
    return Response.json({ error: "Could not save the PDF URL." }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorize();
  if (authError) return authError;
  const courseId = await routeCourseId(params);
  if (!courseId) return Response.json({ error: "Invalid course ID." }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (!isMaterialType(body.type)) return Response.json({ error: "Material type must be material or summary." }, { status: 400 });

  const config = storageConfig();
  if (!config) return Response.json({ error: "Supabase Storage is not configured on the server." }, { status: 503 });
  try {
    await connectToDatabase();
    const course = await Course.findById(courseId).select(fieldForType(body.type)).lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    const currentUrl = course[fieldForType(body.type)];
    if (currentUrl) {
      const deleteUrl = new URL(`/storage/v1/object/${BUCKET}`, config.url);
      const response = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${config.serviceKey}`,
          apikey: config.serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prefixes: [objectPath(courseId.toString(), body.type)] }),
        cache: "no-store",
      });
      if (!response.ok) {
        console.error(`[study-materials] Supabase PDF deletion failed (status ${response.status}).`);
        return Response.json({ error: "Could not delete the PDF from Supabase Storage." }, { status: 502 });
      }
    }
    await Course.updateOne({ _id: courseId }, { $unset: { [fieldForType(body.type)]: "" } });
    await Promise.all([
      CourseMaterialChunk.deleteMany({ courseId, kind: body.type }),
      CourseMaterialJob.deleteOne({ courseId, kind: body.type }),
    ]);
    return Response.json({ deleted: true });
  } catch (error) {
    console.error("[study-materials] Could not delete course PDF.", error);
    return Response.json({ error: "Could not delete the PDF." }, { status: 500 });
  }
}
