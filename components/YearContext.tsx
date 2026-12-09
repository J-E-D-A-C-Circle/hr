"use client";

import React, { createContext, useContext, useState, useEffect, useMemo } from "react";

interface YearContextValue {
  activeYear: string; // e.g. "2026", "2027", "all"
  setActiveYear: (year: string) => void;
  availableYears: string[]; // e.g. ["2026", "2027", "2028", ...]
}

const STORAGE_KEY = "tempstaff_active_year";

const YearContext = createContext<YearContextValue>({
  activeYear: String(new Date().getFullYear()),
  setActiveYear: () => {},
  availableYears: ["2026", "2027", "2028"],
});

export function YearProvider({ children }: { children: React.ReactNode }) {
  const currentYear = new Date().getFullYear();

  const availableYears = useMemo(() => {
    const startYear = 2026;
    const endYear = Math.max(currentYear + 2, 2028);
    const list: string[] = [];
    for (let y = startYear; y <= endYear; y++) {
      list.push(String(y));
    }
    return list;
  }, [currentYear]);

  const [activeYear, setActiveYearState] = useState<string>(String(currentYear));

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && (saved === "all" || availableYears.includes(saved))) {
        setActiveYearState(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [availableYears]);

  const setActiveYear = (year: string) => {
    setActiveYearState(year);
    try {
      localStorage.setItem(STORAGE_KEY, year);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <YearContext.Provider value={{ activeYear, setActiveYear, availableYears }}>
      {children}
    </YearContext.Provider>
  );
}

export function useOperatingYear() {
  return useContext(YearContext);
}
