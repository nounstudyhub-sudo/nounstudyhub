import assert from "node:assert/strict";
import test from "node:test";
import { getAdminDisplayName } from "./admin-display-name";

function withAdminEnvironment<T>(displayName: string | undefined, username: string | undefined, run: () => T) {
  const previousDisplayName = process.env.ADMIN_DISPLAY_NAME;
  const previousUsername = process.env.ADMIN_USERNAME;
  if (displayName === undefined) delete process.env.ADMIN_DISPLAY_NAME;
  else process.env.ADMIN_DISPLAY_NAME = displayName;
  if (username === undefined) delete process.env.ADMIN_USERNAME;
  else process.env.ADMIN_USERNAME = username;
  try {
    return run();
  } finally {
    if (previousDisplayName === undefined) delete process.env.ADMIN_DISPLAY_NAME;
    else process.env.ADMIN_DISPLAY_NAME = previousDisplayName;
    if (previousUsername === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = previousUsername;
  }
}

test("admin display name prefers its optional override", () => {
  assert.equal(withAdminEnvironment("  Khalifa Abiola  ", "Khalifa@NounStudyHub.com", getAdminDisplayName), "Khalifa Abiola");
});

test("admin display name uses the trimmed username before its email suffix", () => {
  assert.equal(withAdminEnvironment(undefined, "  Khalifa@NounStudyHub.com  ", getAdminDisplayName), "Khalifa");
});

test("admin display name capitalizes usernames without an email suffix", () => {
  assert.equal(withAdminEnvironment(undefined, "khalifa", getAdminDisplayName), "Khalifa");
});
