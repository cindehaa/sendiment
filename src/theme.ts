export const THEMES = ["ocean", "sun", "moon"] as const;

export type ThemeId = (typeof THEMES)[number];

const STORAGE_KEY = "sendiment-theme";

export const THEME_LABELS: Record<ThemeId, string> = {
  ocean: "ocean wave",
  sun: "sun",
  moon: "moon",
};

export function isThemeId(value: string): value is ThemeId {
  return (THEMES as readonly string[]).includes(value);
}

export function loadTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && isThemeId(stored)) return stored;
  } catch {
    // ignore
  }
  return "ocean";
}

export function saveTheme(theme: ThemeId): void {
  localStorage.setItem(STORAGE_KEY, theme);
}

export function nextTheme(theme: ThemeId): ThemeId {
  const index = THEMES.indexOf(theme);
  return THEMES[(index + 1) % THEMES.length]!;
}
