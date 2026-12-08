import { normalizeLeaderboardPeriod, type LeaderboardPeriod } from "./leaderboard-period";

const periodChangeEvent = "leaderboard-period-change";

export function subscribeToLeaderboardPeriod(onChange: () => void) {
  if (typeof window === "undefined") return () => undefined;
  const url = new URL(window.location.href);
  const requested = url.searchParams.get("period");
  const normalized = normalizeLeaderboardPeriod(requested);
  if (requested && requested !== normalized) {
    url.searchParams.set("period", normalized);
    window.history.replaceState(window.history.state, "", url);
  }
  window.addEventListener("popstate", onChange);
  window.addEventListener(periodChangeEvent, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(periodChangeEvent, onChange);
  };
}

export function getLeaderboardPeriodFromUrl(): LeaderboardPeriod {
  if (typeof window === "undefined") return "last30";
  return normalizeLeaderboardPeriod(new URL(window.location.href).searchParams.get("period"));
}

export function getServerLeaderboardPeriod(): LeaderboardPeriod {
  return "last30";
}

export function updateLeaderboardPeriodUrl(
  period: LeaderboardPeriod,
  replace?: (href: string, options: { scroll: false }) => void,
) {
  const url = new URL(window.location.href);
  url.searchParams.set("period", period);
  const href = `${url.pathname}${url.search}${url.hash}`;
  if (replace) replace(href, { scroll: false });
  window.history.replaceState(window.history.state, "", url);
  window.dispatchEvent(new Event(periodChangeEvent));
}
