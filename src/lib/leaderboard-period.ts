export type LeaderboardPeriod = "last30" | "prev30";

type DateParts = { year: number; month: number; day: number };

const timeZone = "Africa/Lagos";
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone,
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function getLocalDateParts(date: Date): DateParts {
  const parts = dateFormatter.formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  return {
    year: values.year,
    month: values.month,
    day: values.day,
  };
}

function datePartsForOffset(date: Date, daysAgo: number): DateParts {
  const local = getLocalDateParts(date);
  const shifted = new Date(Date.UTC(local.year, local.month - 1, local.day - daysAgo));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function startOfLagosDay(parts: DateParts): Date {
  const utcGuess = Date.UTC(parts.year, parts.month - 1, parts.day);
  const localParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(utcGuess));
  const values = Object.fromEntries(localParts.map((part) => [part.type, Number(part.value)]));
  const representedAsUtc = Date.UTC(
    values.year,
    values.month - 1,
    values.day,
    values.hour,
    values.minute,
    values.second,
  );
  return new Date(utcGuess - (representedAsUtc - utcGuess));
}

export function normalizeLeaderboardPeriod(value: string | null | undefined): LeaderboardPeriod {
  if (value === "prev30" || value === "last_month" || value === "last-month") return "prev30";
  return "last30";
}

function formatDate(date: Date, includeYear: boolean): string {
  return date.toLocaleDateString("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  });
}

export function getLeaderboardPeriodRange(
  period: LeaderboardPeriod,
  now = new Date(),
) {
  const currentStart = startOfLagosDay(datePartsForOffset(now, 29));
  const previousStart = startOfLagosDay(datePartsForOffset(now, 59));
  const start = period === "last30" ? currentStart : previousStart;
  const end = period === "last30" ? now : currentStart;
  const endDate = period === "last30" ? now : new Date(currentStart.getTime() - 1);
  const startYear = Number(formatDate(start, true).slice(-4));
  const endYear = Number(formatDate(endDate, true).slice(-4));
  const startLabel = formatDate(start, startYear !== endYear);
  const endLabel = formatDate(endDate, true);

  return {
    start,
    end,
    endExclusive: period === "prev30",
    label: `${startLabel} – ${endLabel}`,
  };
}
