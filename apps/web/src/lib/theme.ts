export type ThemeChoice = 'dark' | 'light' | 'system';

export function resolveTheme(theme: ThemeChoice): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme;
}

export function applyTheme(theme: ThemeChoice): void {
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
  // Keeps native controls (scrollbars, form widgets, date pickers) on the
  // same side of the theme as the app's own tokens.
  document.documentElement.style.colorScheme = resolved;
}
