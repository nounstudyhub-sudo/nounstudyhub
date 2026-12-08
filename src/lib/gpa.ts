export const gradeBands = [
  { grade: "A", gradePoint: 5, minimumScore: 70 },
  { grade: "B", gradePoint: 4, minimumScore: 60 },
  { grade: "C", gradePoint: 3, minimumScore: 50 },
  { grade: "D", gradePoint: 2, minimumScore: 45 },
  { grade: "E", gradePoint: 1, minimumScore: 40 },
  { grade: "F", gradePoint: 0, minimumScore: 0 },
] as const;

export type GradeLetter = (typeof gradeBands)[number]["grade"];
export type GpaCourse = {
  course_code: string;
  course_title: string;
  credit_unit: number;
  score: number;
  grade: GradeLetter;
  grade_point: number;
};

export class GpaInputError extends Error {}

export function gradeForScore(value: string | number) {
  const scoreText = String(value).trim();
  if (scoreText.length > 128 || !/^\d+(?:\.\d+)?$/.test(scoreText)) return null;

  const [wholeText, fraction = ""] = scoreText.split(".");
  const whole = Number(wholeText);
  if (whole > 100 || (whole === 100 && /[1-9]/.test(fraction))) return null;
  const band = gradeBands.find((item) => whole >= item.minimumScore);
  if (!band) return null;

  return { score: Number(scoreText), grade: band.grade, gradePoint: band.gradePoint };
}

export function normalizeGpaCourses(value: unknown): GpaCourse[] {
  if (!Array.isArray(value) || value.length === 0) throw new GpaInputError("Add at least one valid course.");
  const seenCodes = new Set<string>();
  return value.map((entry) => {
    if (!entry || typeof entry !== "object") throw new GpaInputError("Each course must be complete.");
    const course = entry as Record<string, unknown>;
    const code = typeof course.course_code === "string" ? course.course_code.trim().toUpperCase() : "";
    const title = typeof course.course_title === "string" ? course.course_title.trim() : "";
    const creditUnit = Number(course.credit_unit);
    if (!code || code.length > 160 || !title || title.length > 160) {
      throw new GpaInputError("Enter a course name or code (160 characters or fewer).");
    }
    if (seenCodes.has(code)) throw new GpaInputError("A course can only be added once per semester.");
    seenCodes.add(code);
    if (!Number.isInteger(creditUnit) || creditUnit < 1 || creditUnit > 6) {
      throw new GpaInputError("Credit units must be between 1 and 6.");
    }
    const scoreInput = typeof course.score === "string" || typeof course.score === "number" ? course.score : "";
    const grade = gradeForScore(scoreInput);
    if (!grade) throw new GpaInputError("Scores must be numbers from 0 to 100.");
    return {
      course_code: code,
      course_title: title,
      credit_unit: creditUnit,
      score: grade.score,
      grade: grade.grade,
      grade_point: grade.gradePoint,
    };
  });
}

export function calculateGpaTotals(courses: Pick<GpaCourse, "credit_unit" | "grade_point">[]) {
  return courses.reduce(
    (total, course) => ({
      credits: total.credits + course.credit_unit,
      points: total.points + course.credit_unit * course.grade_point,
    }),
    { credits: 0, points: 0 },
  );
}

function roundedHundredths(numerator: bigint, denominator: bigint) {
  if (denominator <= BigInt(0)) return BigInt(0);
  return (numerator * BigInt(200) + denominator) / (denominator * BigInt(2));
}

export function formatGpa(points: number, credits: number) {
  if (!Number.isSafeInteger(points) || !Number.isSafeInteger(credits) || credits <= 0) return "0.00";
  const rounded = roundedHundredths(BigInt(points), BigInt(credits));
  return `${rounded / BigInt(100)}.${String(rounded % BigInt(100)).padStart(2, "0")}`;
}

export function formatGpaMiddleDot(points: number, credits: number) {
  return formatGpa(points, credits).replace(".", "·");
}

export function compareGpa(leftPoints: number, leftCredits: number, rightPoints: number, rightCredits: number) {
  const left = BigInt(leftPoints) * BigInt(rightCredits);
  const right = BigInt(rightPoints) * BigInt(leftCredits);
  return left > right ? 1 : left < right ? -1 : 0;
}

export function getAcademicStanding(points: number, credits: number) {
  if (credits <= 0) return "No standing yet";
  // Verify these standing bands against the current NOUN regulations before release.
  if (BigInt(points) * BigInt(2) >= BigInt(credits) * BigInt(9)) return "First Class";
  if (BigInt(points) * BigInt(2) >= BigInt(credits) * BigInt(7)) return "Second Class Upper";
  if (BigInt(points) * BigInt(5) >= BigInt(credits) * BigInt(12)) return "Second Class Lower";
  if (BigInt(points) * BigInt(2) >= BigInt(credits) * BigInt(3)) return "Third Class";
  if (points >= credits) return "Pass";
  return "Fail";
}

export function formatGpaChange(
  newPoints: number,
  newCredits: number,
  previousPoints: number,
  previousCredits: number,
) {
  if (newCredits <= 0) return "+0.00";
  if (![newPoints, newCredits, previousPoints, previousCredits].every(Number.isSafeInteger)) return "+0.00";
  const previousDenominator = BigInt(Math.max(previousCredits, 1));
  const numerator = BigInt(newPoints) * previousDenominator - BigInt(previousPoints) * BigInt(newCredits);
  const denominator = BigInt(newCredits) * previousDenominator;
  const sign = numerator < BigInt(0) ? "-" : "+";
  const rounded = roundedHundredths(numerator < BigInt(0) ? -numerator : numerator, denominator);
  return `${sign}${rounded / BigInt(100)}.${String(rounded % BigInt(100)).padStart(2, "0")}`;
}
