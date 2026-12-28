"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * The platforms ticked in "Run these ads", shared with the rest of the campaign page, so it only
 * shows what those platforms use: no Facebook settings or Google preview on a YouTube campaign.
 */
export type Choice = { platforms: string[]; youtubeVideo?: string | null; youtubeLink?: string | null };

const Ctx = createContext<{ choice: Choice; set: (c: Choice) => void } | null>(null);

export function PlatformChoiceProvider({ initial, children }: { initial: string[]; children: ReactNode }) {
  const [choice, set] = useState<Choice>({ platforms: initial });
  return <Ctx.Provider value={{ choice, set }}>{children}</Ctx.Provider>;
}

export const useChoice = () => useContext(Ctx);

/** Whether any of these platforms is chosen. With nothing ticked yet, everything shows. */
export function useUses(...any: string[]) {
  const chosen = useContext(Ctx)?.choice.platforms ?? [];
  return !chosen.length || any.some((p) => chosen.includes(p));
}

export function ForPlatforms({ any, children }: { any: string[]; children: ReactNode }) {
  return useUses(...any) ? <>{children}</> : null;
}
