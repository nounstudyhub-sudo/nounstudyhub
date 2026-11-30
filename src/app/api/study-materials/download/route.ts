import { NextResponse } from "next/server";
import { connectToDatabase } from "@/db";
import { Course, objectIdOrNull } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { createSignedCoursePdfUrl } from "@/lib/course-storage";
import { getPublicOrigin } from "@/lib/public-origin";
import type { MaterialType } from "@/lib/course-storage";

function isMaterialType(value: string | null): value is MaterialType {
  return value === "material" || value === "summary";
}

export async function GET(request: Request) {
  try {
    await requireUser();
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      const loginUrl = new URL("/login", getPublicOrigin(request));
      loginUrl.searchParams.set("next", new URL(request.url).pathname + new URL(request.url).search);
      return NextResponse.redirect(loginUrl);
    }
    console.error("[study-material-download] Could not verify app session:", error);
    return Response.json({ error: "Could not verify your session." }, { status: 503 });
  }

  const url = new URL(request.url);
  const courseId = objectIdOrNull(url.searchParams.get("courseId"));
  const type = url.searchParams.get("type");
  if (!courseId || !isMaterialType(type)) {
    return Response.json({ error: "A valid course and material type are required." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const field = type === "material" ? "materialPdfUrl" : "summaryPdfUrl";
    const course = await Course.findById(courseId).select(field).lean();
    const storedUrl = course?.[field];
    if (!storedUrl?.trim()) return Response.json({ error: "This PDF is not available." }, { status: 404 });

    const signedUrl = await createSignedCoursePdfUrl(courseId.toString(), type);
    const response = NextResponse.redirect(signedUrl, 302);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[study-material-download] Could not create signed download URL:", error);
    return Response.json({ error: "Could not prepare this PDF download." }, { status: 503 });
  }
}
