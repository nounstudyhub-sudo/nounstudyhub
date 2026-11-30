import { cookies } from "next/headers";
import { connectToDatabase } from "@/db";
import { Session, User, idString } from "@/db/models";
import { APP_SESSION_COOKIE } from "@/lib/auth/constants";

export { APP_SESSION_COOKIE } from "@/lib/auth/constants";

export async function getLegacyCurrentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(APP_SESSION_COOKIE)?.value;
  if (!token) return null;

  await connectToDatabase();
  const session = await Session.findOne({ token, expiresAt: { $gt: new Date() } }).lean();
  if (session) {
    const user = await User.findById(session.userId).lean();
    if (user?.isActive) return { ...user, id: idString(user._id) };
  }
  return null;
}
