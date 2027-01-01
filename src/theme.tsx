import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SEASONS, type Season } from './data/site';

type ThemeCtx = {
  season: Season;
  setSeason: (s: Season) => void;
  cycleSeason: () => void;
};

const Ctx = createContext<ThemeCtx | null>(null);
const KEY = 'koi-season';

function initialSeason(): Season {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && saved in SEASONS) return saved as Season;
  } catch {
    /* storage can be unavailable */
  }
  return 'day';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [season, setSeasonState] = useState<Season>(initialSeason);

  const setSeason = useCallback((s: Season) => setSeasonState(s), []);
  const cycleSeason = useCallback(() => setSeasonState((prev) => SEASONS[prev].next), []);

  useEffect(() => {
    const root = document.documentElement;
    const def = SEASONS[season];
    root.dataset.season = season;
    root.style.setProperty('--accent', def.accent);
    root.style.setProperty('--accent-hi', def.accentHi);
    root.style.setProperty('--accent-ink', def.accentInk);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', sideColor(season));
    try {
      localStorage.setItem(KEY, season);
    } catch {
      /* ignore */
    }
  }, [season]);

  const value = useMemo(() => ({ season, setSeason, cycleSeason }), [season, setSeason, cycleSeason]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function sideColor(s: Season): string {
  if (s === 'day') return '#071013';
  if (s === 'night') return '#070b16';
  if (s === 'sakura') return '#140a10';
  return '#081017';
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('ThemeProvider is missing');
  return ctx;
}
