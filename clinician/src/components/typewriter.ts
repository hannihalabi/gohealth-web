"use client";
import { useEffect, useRef, useState } from "react";

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Animate each requested briefing. Later background updates and reviews appear at once.
 * `typed`: the text was already shown once, for example before the clinician opened another tab, so it appears at once.
 */
export function useTypewriter(lines: string[], real: boolean, replay: number, typed = false) {
  const [line, setLine] = useState(typed ? lines.length : 0);
  const [chars, setChars] = useState(0);
  const typedReal = useRef(typed);
  const lastReplay = useRef(replay);
  const text = lines.join("\n");
  useEffect(() => {
    const poked = replay !== lastReplay.current;
    lastReplay.current = replay;
    if (reducedMotion() || (typedReal.current && !poked)) {
      setLine(lines.length);
      return;
    }
    if (real) typedReal.current = true;
    setLine(0);
    setChars(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, replay]);
  useEffect(() => {
    if (line >= lines.length) return;
    const full = lines[line].length;
    const t = setTimeout(() => {
      if (chars < full) setChars((c) => Math.min(full, c + 2));
      else { setLine((l) => l + 1); setChars(0); }
    }, chars < full ? 18 : 420);
    return () => clearTimeout(t);
  }, [line, chars, lines]);
  const shown = lines.map((l, i) => (i < line ? l : i === line ? l.slice(0, chars) : ""));
  return { shown, typing: line < lines.length, skip: () => setLine(lines.length) };
}
