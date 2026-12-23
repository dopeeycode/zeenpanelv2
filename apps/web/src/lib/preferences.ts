"use client";

import { createStored } from "@/lib/stored";

export type Preferences = { sounds: boolean; light: boolean };

const preferences = createStored<Preferences>("zeenpanel:preferencias:v1", { sounds: false, light: false });
export const usePreferences = preferences.use;

export function setPreference(key: keyof Preferences, value: boolean) {
  if (preferences.write({ [key]: value })) playSound();
}

let audio: AudioContext | undefined;

/** Toque curto de confirmação, só com os efeitos sonoros ligados. */
export function playSound() {
  if (!preferences.read().sounds) return;
  audio ??= new AudioContext();
  const start = audio.currentTime;
  const gain = audio.createGain();
  gain.connect(audio.destination);
  gain.gain.setValueAtTime(0.05, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
  const tone = audio.createOscillator();
  tone.frequency.setValueAtTime(660, start);
  tone.frequency.setValueAtTime(880, start + 0.07);
  tone.connect(gain);
  tone.start(start);
  tone.stop(start + 0.2);
}
