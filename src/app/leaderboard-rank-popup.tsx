'use client';

import { Sparkles, TrendingUp, X } from "lucide-react";
import { useEffect } from "react";

export type LeaderboardPopupEvent = {
  eventId: string;
  type: "assigned" | "climbed" | "dropped" | "new_first";
  title: string;
  message: string;
};

export default function LeaderboardRankPopup({ event, onViewLeaderboard, onClose }: {
  event: LeaderboardPopupEvent;
  onViewLeaderboard: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isClimb = event.type === "climbed";
  return <div className="rank-popup-backdrop">
    <section className="rank-popup-card" role="alertdialog" aria-modal="false" aria-labelledby="rank-popup-title" aria-describedby="rank-popup-message">
      <div className="rank-popup-header">
        <span className={`rank-popup-icon ${isClimb ? "climb" : ""}`}>
          {isClimb ? <TrendingUp size={21} aria-hidden="true"/> : <Sparkles size={21} aria-hidden="true"/>}
        </span>
        <div className="rank-popup-copy">
          <h2 id="rank-popup-title">{event.title}</h2>
          <p id="rank-popup-message">{event.message}</p>
        </div>
        <button type="button" className="rank-popup-close" aria-label="Close" onClick={onClose}><X size={17}/></button>
      </div>
      <button type="button" className="rank-popup-primary" onClick={onViewLeaderboard}>View leaderboard →</button>
    </section>
  </div>;
}
