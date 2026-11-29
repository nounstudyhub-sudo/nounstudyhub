'use client';

import { Trophy, TrendingUp, X } from "lucide-react";
import { formatOrdinalRank, type RankMilestoneType } from "@/lib/leaderboard-rank";

export default function LeaderboardRankPopup({ milestone, currentRank, onViewLeaderboard, onClose }: {
  milestone: RankMilestoneType;
  currentRank: number;
  onViewLeaderboard: () => void;
  onClose: () => void;
}) {
  const message = milestone === "STARTED"
    ? "You're on the board! Your leaderboard journey has started — attempt more mocks to climb higher."
    : milestone === "FIRST_PLACE"
      ? "New #1! You just took 1st place on the leaderboard. Keep attempting mocks to defend your spot!"
      : `Moving up! You just climbed to ${formatOrdinalRank(currentRank)} position on the leaderboard. Attempt more mocks to rise even higher!`;

  return <div className="rank-popup-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="rank-popup-card" role="dialog" aria-modal="true" aria-labelledby="rank-popup-title">
      <button type="button" className="rank-popup-close" aria-label="Close leaderboard update" onClick={onClose}><X size={18}/></button>
      <span className="rank-popup-icon">{milestone === "STARTED" ? <TrendingUp size={25}/> : <Trophy size={25}/>}</span>
      <span className="rank-popup-kicker">LEADERBOARD UPDATE</span>
      <h2 id="rank-popup-title">{milestone === "STARTED" ? "You’re on the board!" : milestone === "FIRST_PLACE" ? "You reached #1!" : "You climbed higher!"}</h2>
      <p>{message}</p>
      <div className="rank-popup-actions">
        <button type="button" className="rank-popup-primary" onClick={onViewLeaderboard}>View Leaderboard</button>
        <button type="button" className="rank-popup-secondary" onClick={onClose}>Keep Practicing</button>
      </div>
    </section>
  </div>;
}
