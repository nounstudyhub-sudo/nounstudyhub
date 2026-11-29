export type RankMilestoneType = "STARTED" | "FIRST_PLACE" | "CLIMBED";

export function getRankMilestone(currentRank: number, lastNotifiedRank: number | null): RankMilestoneType | null {
  if (!Number.isInteger(currentRank) || currentRank < 1) return null;
  if (lastNotifiedRank === null) return "STARTED";
  if (currentRank === 1 && lastNotifiedRank > 1) return "FIRST_PLACE";
  if (currentRank < lastNotifiedRank && currentRank > 1) return "CLIMBED";
  return null;
}

export function formatOrdinalRank(rank: number) {
  const remainder = rank % 100;
  const suffix = remainder >= 11 && remainder <= 13 ? "th" : rank % 10 === 1 ? "st" : rank % 10 === 2 ? "nd" : rank % 10 === 3 ? "rd" : "th";
  return `${rank}${suffix}`;
}
