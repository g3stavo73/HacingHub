export type ThemeChoice = 'dark' | 'light' | 'system';

export function resolveTheme(theme: ThemeChoice): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme;
}

export function applyTheme(theme: ThemeChoice): void {
  document.documentElement.dataset.theme = resolveTheme(theme);
}
