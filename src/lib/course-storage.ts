const BUCKET = "study-materials";
export type MaterialType = "material" | "summary";

export async function createSignedCoursePdfUrl(courseId: string, type: MaterialType) {
  const rawUrl = process.env.SUPABASE_URL?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !serviceKey) {
    throw new Error("Supabase Storage signed URLs require SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }

  const storageUrl = new URL(rawUrl);
  if (storageUrl.protocol !== "https:" && storageUrl.hostname !== "localhost") {
    throw new Error("Supabase Storage URL must use HTTPS.");
  }
  const path = `${courseId}/${type}.pdf`;
  const signUrl = new URL(
    `/storage/v1/object/sign/${BUCKET}/${path}`,
    storageUrl.origin,
  );
  const response = await fetch(signUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn: 300 }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Supabase signed download URL creation failed with status ${response.status}.`);
  }

  const result = await response.json() as { signedURL?: unknown; signedUrl?: unknown; url?: unknown };
  const signedPath = [result.signedURL, result.signedUrl, result.url]
    .find((value): value is string => typeof value === "string" && value.length > 0);
  if (!signedPath) throw new Error("Supabase returned no signed download URL.");

  const signedUrl = signedPath.startsWith("http")
    ? new URL(signedPath)
    : new URL(
      signedPath.startsWith("/storage/v1/")
        ? signedPath
        : `/storage/v1${signedPath.startsWith("/") ? signedPath : `/${signedPath}`}`,
      storageUrl.origin,
    );
  if (signedUrl.origin !== storageUrl.origin || !signedUrl.pathname.includes("/object/sign/")) {
    throw new Error("Supabase returned an invalid signed download URL.");
  }
  return signedUrl;
}
