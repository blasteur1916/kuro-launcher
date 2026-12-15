import type { ThemeMeta } from "../../types";

export default {
  name: "SCPLEGION",
  author: "SCPLEGION",
  description: "terminal // phosphor green on void",
  options: [
    { id: "scanlines", label: "scanlines + crt sweep", default: true },
    { id: "ascii", label: "dithered covers in library", default: false },
    { id: "sound", label: "key clicks", default: false },
  ],
} satisfies ThemeMeta;
