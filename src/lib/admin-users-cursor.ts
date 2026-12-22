import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { AdminUserSort } from "@/lib/admin-users";

type AdminUserCursor = { id: string; sortValue: string; sort: AdminUserSort };

function getKey() {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (!secret) throw new Error("ADMIN_SESSION_SECRET is required to encrypt admin user cursors.");
  return createHash("sha256").update(secret).digest();
}

export function signAdminUserCursor(cursor: AdminUserCursor) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(cursor)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function verifyAdminUserCursor(token: string, sort: AdminUserSort): AdminUserCursor | null {
  if (!/^[\w-]+$/.test(token) || token.length > 1024) return null;

  try {
    const data = Buffer.from(token, "base64url");
    if (data.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", getKey(), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    const plaintext = Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]);
    const parsed: unknown = JSON.parse(plaintext.toString("utf8"));
    if (
      typeof parsed !== "object"
      || parsed === null
      || !("id" in parsed)
      || !("sortValue" in parsed)
      || !("sort" in parsed)
      || typeof parsed.id !== "string"
      || !/^[a-f\d]{24}$/i.test(parsed.id)
      || typeof parsed.sortValue !== "string"
      || parsed.sort !== sort
    ) return null;
    return parsed as AdminUserCursor;
  } catch {
    return null;
  }
}
