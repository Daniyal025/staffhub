export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_KEY = 'staffhub.theme';

function isChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** The theme the person chose on this device; "system" until they choose. */
export function getThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return isChoice(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

/** Remembers the choice and applies it to <html data-theme>. */
export function applyTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage can be unavailable (private windows); the theme still applies for this visit.
  }
  const dark =
    choice === 'dark' ||
    (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

/** Re-applies "Match system" when the OS switches between light and dark; returns a stop function. */
export function watchSystemTheme(): () => void {
  // Some embedded browsers and test environments have no matchMedia.
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (getThemeChoice() !== 'system') return;
    document.documentElement.dataset.theme = query.matches ? 'dark' : 'light';
  };
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}
