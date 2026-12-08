import { connectToDatabase } from "@/db";
import { FlaggedQuestion, idString, withId } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

async function listFlaggedQuestions() {
  try {
    await requireAdmin();
    await connectToDatabase();
    const [rows, pendingCount, dismissedCount, deletedCount] = await Promise.all([
      FlaggedQuestion.find()
        .sort({ createdAt: -1 })
        .populate("questionId")
        .populate("courseId", "code title")
        .populate("userId", "username matriculationNumber")
        .lean(),
      FlaggedQuestion.countDocuments({ status: { $in: ["pending", "raw_student_flag", "ready_for_approval"] } }),
      FlaggedQuestion.countDocuments({ status: "dismissed" }),
      FlaggedQuestion.countDocuments({ status: "deleted" }),
    ]);
    const flaggedQuestions = rows.map((row) => {
      const populated = row as unknown as {
        _id: unknown;
        questionId: ({ _id: unknown; question: string; questionType: string; optionA: string | null; optionB: string | null; optionC: string | null; optionD: string | null; correctAnswer: string; explanation: string | null } | null);
        courseId: ({ _id: unknown; code: string; title: string } | null);
        userId: ({ _id: unknown; username: string; matriculationNumber: string } | null);
        status: string;
        origin?: "AI_ANALYZED" | "RAW_FALLBACK";
        aiProvider?: "groq" | "gemini" | "openrouter" | null;
        aiPriority?: number | null;
        attempts?: { provider: "groq" | "openrouter" | "gemini"; ok: boolean; error?: string | null }[];
        resolvedAt?: Date | null;
        resolvedBy?: string | null;
        aiProposal?: {
          question?: string | null;
          questionType?: string | null;
          optionA?: string | null;
          optionB?: string | null;
          optionC?: string | null;
          optionD?: string | null;
          correctAnswer?: string | null;
          reasoning?: string | null;
          pdfCitation?: string | null;
        };
        reason: string;
        createdAt: Date;
      };
      return {
        id: idString(populated._id),
        questionId: populated.questionId ? withId(populated.questionId) : null,
        course: populated.courseId ? withId(populated.courseId) : null,
        user: populated.userId ? withId(populated.userId) : null,
        status: populated.status,
        origin: populated.origin ?? "RAW_FALLBACK",
        aiProvider: populated.aiProvider ?? null,
        aiPriority: populated.aiPriority ?? null,
        attempts: populated.attempts ?? [],
        aiProposal: populated.aiProposal ?? null,
        reason: populated.reason,
        createdAt: populated.createdAt,
        resolvedAt: populated.resolvedAt ?? null,
        resolvedBy: populated.resolvedBy ?? null,
      };
    });
    return Response.json({ flaggedQuestions, pendingCount, dismissedCount, deletedCount });
  } catch (error) {
    if (error instanceof Error && (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN")) {
      return Response.json({ error: "Admin access required." }, { status: 401 });
    }
    console.error(`[admin:flagged-questions] Could not load queue (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not load flagged questions." }, { status: 500 });
  }
}

export async function GET() { return listFlaggedQuestions(); }
export async function POST() { return listFlaggedQuestions(); }
