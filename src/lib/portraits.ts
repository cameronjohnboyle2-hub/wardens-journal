import type { Character } from "./journal";

type Portrait = { src: string; alt: string; width: number; height: number };

export const portraits: Record<Character, Portrait> = {
  leafland: {
    src: "/art/leafland-field.webp",
    alt: "Leafland and two dire wolves overlooking a bridge in the mist",
    width: 1100, height: 1100,
  },
  grug: {
    src: "/art/grug-field.webp",
    alt: "Provisional watercolor portrait of Grug in a mountain pass",
    width: 1100, height: 733,
  },
  galador: {
    src: "/art/galador-field.webp",
    alt: "Provisional watercolor portrait of Galador, an elven wizard",
    width: 1100, height: 733,
  },
  balasar: {
    src: "/art/balasar-field.webp",
    alt: "Provisional watercolor portrait of Balasar, a dragonborn",
    width: 1100, height: 733,
  },
};
