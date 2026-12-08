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
  return <div className="pointer-events-none fixed inset-0 z-[45]">
    <section className="pointer-events-auto fixed top-[72px] left-4 right-4 mx-auto w-auto max-w-[380px] rounded-[18px] border border-[#dfe9e2] bg-white p-4 shadow-lg md:top-auto md:left-auto md:bottom-6 md:right-6" role="alertdialog" aria-modal="false" aria-labelledby="rank-popup-title" aria-describedby="rank-popup-message">
      <div className="flex items-start gap-3">
        <span className={isClimb
          ? "flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-[#fef3c7] text-[#d97706]"
          : "flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-amber-100 text-[#0f8d5d]"}>
          {isClimb ? <TrendingUp size={20} aria-hidden="true"/> : <Sparkles size={20} aria-hidden="true"/>}
        </span>
        <div className="min-w-0 flex-1 pr-1">
          <h2 id="rank-popup-title" className="font-serif text-[17px] font-bold leading-snug text-neutral-900">{event.title}</h2>
          <p id="rank-popup-message" className="mt-1 text-[13px] leading-relaxed text-[#5b6b62]">{event.message}</p>
        </div>
        <button type="button" className="flex w-8 h-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-[#0f8d5d]" aria-label="Close" onClick={onClose}><X size={17}/></button>
      </div>
      <button type="button" className="mt-3.5 flex h-[42px] w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#0f8d5d] text-sm font-semibold text-white hover:bg-[#0b754d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f8d5d]" onClick={onViewLeaderboard}>View leaderboard →</button>
    </section>
  </div>;
}
