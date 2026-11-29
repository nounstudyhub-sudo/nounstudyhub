import assert from "node:assert/strict";
import test from "node:test";
import { getPublicOrigin } from "./public-origin";

function withSiteUrl<T>(value: string | undefined, callback: () => T) {
  const previousValue = process.env.NEXT_PUBLIC_SITE_URL;
  if (value === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = value;
  }

  try {
    return callback();
  } finally {
    if (previousValue === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = previousValue;
    }
  }
}

test("uses the forwarded public origin instead of Render's internal origin", () => {
  withSiteUrl(undefined, () => {
    const request = new Request("https://localhost:10000/auth/callback?code=example", {
      headers: {
        host: "localhost:10000",
        "x-forwarded-host": "www.nounstudyhub.online",
        "x-forwarded-proto": "https",
      },
    });

    assert.equal(getPublicOrigin(request), "https://www.nounstudyhub.online");
  });
});

test("preserves the local development origin", () => {
  withSiteUrl(undefined, () => {
    const request = new Request("http://localhost:3000/auth/callback");
    assert.equal(getPublicOrigin(request), "http://localhost:3000");
  });
});

test("uses the configured public site URL when proxy headers are internal", () => {
  withSiteUrl("https://nounstudyhub.online/path", () => {
    const request = new Request("https://localhost:10000/auth/callback", {
      headers: {
        host: "localhost:10000",
        "x-forwarded-host": "localhost:10000",
      },
    });

    assert.equal(getPublicOrigin(request), "https://nounstudyhub.online");
  });
});
