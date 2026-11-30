import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { createSession, verifyPassword } from "@/lib/auth";
import { normalizeMatriculationNumber } from "@/lib/student-profile";

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const matriculationNumber = normalizeMatriculationNumber(
      typeof body.matriculationNumber === "string" ? body.matriculationNumber.trim() : "",
    );
    const password = typeof body.legacyPassword === "string" ? body.legacyPassword : "";
    if (!/^[a-z0-9_]{3,40}$/.test(username) || !matriculationNumber || !password) {
      return Response.json({ error: "Enter your username, matriculation number, and existing password." }, { status: 400 });
    }

    await connectToDatabase();
    const [usernameUser, matricUser] = await Promise.all([
      User.findOne({ username }).collation({ locale: "en", strength: 2 }),
      User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }),
    ]);
    if (
      !usernameUser
      || !matricUser
      || usernameUser._id.toString() !== matricUser._id.toString()
      || !usernameUser.isActive
      || !await verifyPassword(password, usernameUser.passwordHash)
    ) {
      return Response.json({ error: "Those details do not match an active account." }, { status: 401 });
    }

    await createSession(usernameUser._id.toString());
    return Response.json({
      error: "Account verified. Sign in with your existing password, then verify an email address from the account upgrade prompt.",
    }, { status: 409 });
  } catch (error) {
    console.error("[claim-legacy] Could not verify the Mongo account:", error);
    return Response.json({ error: "Could not verify the account. Please try again." }, { status: 503 });
  }
}
