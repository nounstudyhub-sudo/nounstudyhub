import { connectToDatabase } from "@/db";
import { Session, User, idString } from "@/db/models";

export async function getLegacyCurrentUserForToken(token: string | undefined) {
  if (!token) return null;

  await connectToDatabase();
  const session = await Session.findOne({ token, expiresAt: { $gt: new Date() } }).lean();
  if (session) {
    const user = await User.findById(session.userId).lean();
    if (user?.isActive) return { ...user, id: idString(user._id) };
  }
  return null;
}
