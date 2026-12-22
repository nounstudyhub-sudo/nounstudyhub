import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { AiUsage, CourseRequest, CourseView, Favorite, MockAnswer, MockAttempt, Notification, Session, StudyChat, StudyProgress, User } from "@/db/models";
import { clearSession, requireUser, safeText } from "@/lib/auth";
import { deleteSupabaseAuthUser } from "@/lib/supabase-auth";

export async function GET() {
  try {
    const user = await requireUser();
    return Response.json({ user: profileFields(user) });
  } catch {
    return Response.json({ error: "Please log in." }, { status: 401 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    let payload: unknown;
    try { payload = await request.json(); }
    catch { return Response.json({ error: "Invalid JSON payload." }, { status: 400 }); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return Response.json({ error: "Invalid profile payload." }, { status: 400 });
    const phoneNumber = (payload as Record<string, unknown>).phoneNumber;
    if (typeof phoneNumber !== "string" || !/^(\+234-\d{10}|)$/.test(phoneNumber)) return Response.json({ error: "Phone number must use +234- followed by exactly 10 digits, or be empty." }, { status: 400 });
    await connectToDatabase();
    const updated = await User.findByIdAndUpdate(user.id, { phoneNumber: phoneNumber ? safeText(phoneNumber, 30) : null }, { new: true }).lean();
    if (!updated) return Response.json({ error: "Please log in." }, { status: 401 });
    return Response.json({ user: profileFields(updated) });
  } catch { return Response.json({ error: "Please log in." }, { status: 401 }); }
}

function profileFields(user: {
  username: string;
  email?: string;
  emailVerified?: boolean;
  authProviders?: string[];
  matriculationNumber: string;
  phoneNumber: string | null;
  isActive: boolean;
  createdAt: Date;
}) {
  return {
    username: user.username,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified),
    authProviders: user.authProviders ?? [],
    matriculationNumber: user.matriculationNumber,
    phoneNumber: user.phoneNumber,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

export async function DELETE() {
  try {
    const user = await requireUser();
    if (user.supabaseUserId && (!process.env.SUPABASE_SERVICE_ROLE_KEY || !(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL))) {
      return Response.json({ error: "Account deletion is temporarily unavailable. Please contact support." }, { status: 503 });
    }
    await clearSession();
    if (user.supabaseUserId) await deleteSupabaseAuthUser(user.supabaseUserId);
    await connectToDatabase();
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const attempts = await MockAttempt.find({ userId: user.id }).select("_id").session(session).lean();
        const attemptIds = attempts.map((attempt) => attempt._id);
        await MockAnswer.deleteMany({ attemptId: { $in: attemptIds } }, { session });
        await MockAttempt.deleteMany({ userId: user.id }, { session });
        await CourseView.deleteMany({ userId: user.id }, { session });
        await Favorite.deleteMany({ userId: user.id }, { session });
        await CourseRequest.deleteMany({ userId: user.id }, { session });
        await Notification.deleteMany({ userId: user.id }, { session });
        await AiUsage.deleteMany({ userId: user.id }, { session });
        await StudyProgress.deleteMany({ userId: user.id }, { session });
        await StudyChat.deleteMany({ userId: user.id }, { session });
        await Session.deleteMany({ userId: user.id }, { session });
        await User.deleteOne({ _id: user.id }, { session });
      });
    } finally { await session.endSession(); }
    return Response.json({ deleted: true });
  } catch (error) {
    console.error(`[profile-delete] Could not delete account (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not delete account. Please contact support if sign-in no longer works." }, { status: 500 });
  }
}