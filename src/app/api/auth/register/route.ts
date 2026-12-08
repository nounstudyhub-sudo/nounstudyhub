import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { createSession, hashPassword, publicUser, safeText } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { normalizeNigerianPhoneDigits } from "@/lib/student-profile";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    await connectToDatabase();
    const username = safeText(body.username, 40).trim().toLowerCase();
    const matriculationInput = safeText(body.matriculationNumber, 40).toUpperCase().replace(/[\s/-]/g, "");
    const email = safeText(body.email, 254).trim().toLowerCase();
    const phoneInput = safeText(body.phoneNumber, 32).trim();
    const phoneDigits = normalizeNigerianPhoneDigits(phoneInput);
    const password = String(body.password ?? "");
    if (!/^[a-z0-9_]{3,40}$/.test(username)) return Response.json({ error: "Use 3–40 letters, numbers or underscores for your username." }, { status: 400 });
    if (password.length < 8) return Response.json({ error: "Password must be at least 8 characters." }, { status: 400 });
    if (!/^(?:NOUN?)?\d{9}$/.test(matriculationInput)) return Response.json({ error: "Invalid matriculation number format. Enter 9 digits, optionally prefixed with NOU or NOUN." }, { status: 400 });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (phoneInput && phoneDigits.length !== 10) return Response.json({ error: "Enter exactly 10 phone digits after +234-." }, { status: 400 });
    const matriculationNumber = `NOU${matriculationInput.replace(/^NOUN?/, "")}`;
    const existingUsername = await User.findOne({ username }).collation({ locale: "en", strength: 2 }).select("_id").lean();
    if (existingUsername) return Response.json({ error: "Account already exists." }, { status: 409 });
    const existingMatriculation = await User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }).select("_id").lean();
    if (existingMatriculation) return Response.json({ error: "Account already exists." }, { status: 409 });
    if (email && await User.findOne({ email }).collation({ locale: "en", strength: 2 }).select("_id").lean()) {
      return Response.json({ error: "That email address is already registered." }, { status: 409 });
    }
    const user = await User.create({
      username,
      passwordHash: hashPassword(password),
      email: email || undefined,
      emailVerified: false,
      authProviders: ["password"],
      matriculationNumber,
      phoneNumber: phoneDigits ? `+234-${phoneDigits}` : null,
    });
    await createNotification("manual-signup", {
      recipientType: "admin",
      recipientId: null,
      type: "user_joined",
      title: "New student joined",
      message: `New student registered: ${username}`,
      link: "/admin/users",
      meta: { studentId: user._id, username },
    });
    await createSession(user._id.toString());
    return Response.json({ user: publicUser(user) }, { status: 201 });
  } catch (error) {
    const databaseError = error as { code?: number; keyPattern?: Record<string, unknown> };
    if (databaseError.code === 11000) {
      if (databaseError.keyPattern?.username) {
        return Response.json({ error: "Account already exists." }, { status: 409 });
      }
      if (databaseError.keyPattern?.matriculationNumber) {
        return Response.json({ error: "Account already exists." }, { status: 409 });
      }
      if (databaseError.keyPattern?.email) {
        return Response.json({ error: "That email address is already registered." }, { status: 409 });
      }
    }
    const databaseUnavailable = error instanceof Error && (
      error.message.includes("MONGODB_URI") || error.name === "MongooseServerSelectionError"
    );
    console.error(`[auth-register] Account creation failed (database unavailable: ${databaseUnavailable}):`, error);
    return Response.json({ error: "Could not create your account. Please try again." }, { status: databaseUnavailable ? 503 : 500 });
  }
}
