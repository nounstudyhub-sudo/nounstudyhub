import { connectToDatabase } from "@/db";
import { StudyChat } from "@/db/models";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const chats = await StudyChat.find({
      userId: user.id,
      "messages.0": { $exists: true },
    }).select("courseCode").lean();
    return Response.json({ courseCodes: chats.map((chat) => chat.courseCode) });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return Response.json({ error: "Please log in to access your study chats." }, { status: 401 });
    }
    console.error(`[study-assistant] Could not list saved chat courses (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not load courses with saved chats." }, { status: 500 });
  }
}
