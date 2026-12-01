import { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthContext.jsx";

const SlipContext = createContext(null);
const STORAGE_KEY = "alphasport_slip_v1";

function loadStored() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function SlipProvider({ children }) {
  const { user, loading } = useAuth();
  const [legs, setLegs] = useState(loadStored);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(legs));
    } catch {
      // storage unavailable; slip stays in memory
    }
  }, [legs]);

  // Drop any draft ticket once the user signs out
  useEffect(() => {
    if (!loading && !user) setLegs([]);
  }, [loading, user]);

  // One selection per match: picking another odd for the same match replaces it
  const toggleLeg = (leg) => {
    const targetId = String(leg.matchId);
    setLegs((prev) => {
      const exists = prev.find(
        (l) => String(l.matchId) === targetId && l.pick === leg.pick && l.market === leg.market
      );
      if (exists) return prev.filter((l) => String(l.matchId) !== targetId);
      return [...prev.filter((l) => String(l.matchId) !== targetId), { ...leg, matchId: targetId }];
    });
  };

  const removeLeg = (matchId) => {
    const targetId = String(matchId);
    setLegs((prev) => prev.filter((l) => String(l.matchId) !== targetId));
  };

  const replaceLegs = (next) => setLegs(Array.isArray(next) ? next : []);
  const clearSlip = () => setLegs([]);

  const hasMatch = (matchId, pick, market) => {
    const targetId = String(matchId);
    return legs.some(
      (l) =>
        String(l.matchId) === targetId &&
        (pick ? l.pick === pick : true) &&
        (market ? l.market === market : true)
    );
  };

  const totalOdds = Number(legs.reduce((acc, l) => acc * Number(l.odds || 1), 1).toFixed(2));

  return (
    <SlipContext.Provider
      value={{ legs, open, setOpen, toggleLeg, removeLeg, replaceLegs, clearSlip, hasMatch, totalOdds }}
    >
      {children}
    </SlipContext.Provider>
  );
}

export function useSlip() {
  const ctx = useContext(SlipContext);
  if (!ctx) throw new Error("useSlip must be used inside SlipProvider");
  return ctx;
}
