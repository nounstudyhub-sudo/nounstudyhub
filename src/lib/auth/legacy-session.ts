import { cookies } from "next/headers";
import { APP_SESSION_COOKIE } from "@/lib/auth/constants";
import { getLegacyCurrentUserForToken } from "@/lib/auth/session-token";

export { APP_SESSION_COOKIE } from "@/lib/auth/constants";
export { getLegacyCurrentUserForToken } from "@/lib/auth/session-token";

export async function getLegacyCurrentUser() {
  const cookieStore = await cookies();
  return getLegacyCurrentUserForToken(cookieStore.get(APP_SESSION_COOKIE)?.value);
}
