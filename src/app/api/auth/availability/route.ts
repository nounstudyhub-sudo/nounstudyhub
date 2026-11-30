import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { safeText } from "@/lib/auth";
import { normalizeMatriculationNumber } from "@/lib/student-profile";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const username = safeText(params.get("username"), 40).trim().toLowerCase();
  const rawMatriculationNumber = safeText(params.get("matriculationNumber"), 40).trim();
  const matriculationNumber = rawMatriculationNumber
    ? normalizeMatriculationNumber(rawMatriculationNumber)
    : null;
  const email = safeText(params.get("email"), 254).trim().toLowerCase();

  if (username && !/^[a-z0-9_]{3,40}$/.test(username)) {
    return Response.json({ error: "Use 3–40 letters, numbers, or underscores for your username." }, { status: 400 });
  }
  if (rawMatriculationNumber && !matriculationNumber) {
    return Response.json({ error: "Enter a valid NOUN matriculation number." }, { status: 400 });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (!username && !matriculationNumber && !email) {
    return Response.json({
      available: false,
      usernameTaken: false,
      matriculationNumberTaken: false,
      emailTaken: false,
    });
  }

  try {
    await connectToDatabase();
    const [usernameUser, matricUser, emailUser] = await Promise.all([
      username
        ? User.findOne({ username }).collation({ locale: "en", strength: 2 }).select("_id").lean()
        : Promise.resolve(null),
      matriculationNumber
        ? User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }).select("_id").lean()
        : Promise.resolve(null),
      email
        ? User.findOne({ email }).collation({ locale: "en", strength: 2 }).select("_id").lean()
        : Promise.resolve(null),
    ]);
    const usernameTaken = Boolean(usernameUser);
    const matriculationNumberTaken = Boolean(matricUser);
    const emailTaken = Boolean(emailUser);

    return Response.json({
      available: !usernameTaken && !matriculationNumberTaken && !emailTaken,
      canLinkExisting: false,
      claimRequired: false,
      usernameTaken,
      matriculationNumberTaken,
      emailTaken,
    });
  } catch (error) {
    console.error("[auth-availability] MongoDB user lookup failed:", error);
    return Response.json({ error: "Could not verify account details. Please try again." }, { status: 503 });
  }
}
