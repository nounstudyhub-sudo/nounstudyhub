import assert from "node:assert/strict";
import test from "node:test";
import { createSignedCoursePdfUrl } from "./course-storage";

test("creates a signed download URL without exposing the service key", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousFetch = globalThis.fetch;
  process.env.SUPABASE_URL = "https://storage.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-service-key";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), "https://storage.example.test/storage/v1/object/sign/study-materials/course-123/summary.pdf");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer server-only-service-key");
    assert.equal(init?.cache, "no-store");
    return Response.json({ signedURL: "/object/sign/study-materials/course-123/summary.pdf?token=signed" });
  }) as typeof fetch;

  try {
    const signedUrl = await createSignedCoursePdfUrl("course-123", "summary");
    assert.equal(
      signedUrl.toString(),
      "https://storage.example.test/storage/v1/object/sign/study-materials/course-123/summary.pdf?token=signed",
    );
    assert.equal(signedUrl.toString().includes("server-only-service-key"), false);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});
