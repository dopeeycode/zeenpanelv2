"use client";

import { useEffect } from "react";
import { usePreferences } from "@/lib/preferences";

/** Leva o modo leve para o CSS global. */
export function PreferencesSync() {
  const { light } = usePreferences();
  useEffect(() => {
    document.documentElement.toggleAttribute("data-light", light);
  }, [light]);
  return null;
}
