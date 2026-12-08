export type ThemeChoice = 'dark' | 'light' | 'system';
export type AccentChoice = 'mint' | 'blue' | 'violet' | 'amber';
export type LanguageChoice = 'en' | 'pt';

/**
 * Local preference keys. These are the shared contract with the login
 * page: Login.tsx reads/writes the same keys through the helpers below,
 * so a choice made before sign-in survives onto the login page and back.
 */
export const THEME_STORAGE_KEY = 'hacinghub.theme';
export const ACCENT_STORAGE_KEY = 'hacinghub.accent';
export const LANGUAGE_STORAGE_KEY = 'hacinghub.language';
export const NOTIFICATIONS_STORAGE_KEY = 'hacinghub.notifications';

export type NotificationKind = 'runCompletion' | 'errors' | 'approvals' | 'activity';

export interface NotificationPrefs {
  runCompletion: boolean;
  errors: boolean;
  approvals: boolean;
  activity: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  runCompletion: true,
  errors: true,
  approvals: true,
  activity: true,
};

const ACCENTS: AccentChoice[] = ['mint', 'blue', 'violet', 'amber'];

function readStored(key: string): string | null {
  try {
    return window.localStorage?.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Private mode / blocked storage: preferences just don't persist.
  }
}

export function getStoredTheme(): ThemeChoice | null {
  const stored = readStored(THEME_STORAGE_KEY);
  return stored === 'dark' || stored === 'light' || stored === 'system' ? stored : null;
}

export function getStoredAccent(): AccentChoice | null {
  const stored = readStored(ACCENT_STORAGE_KEY);
  return stored && (ACCENTS as string[]).includes(stored) ? (stored as AccentChoice) : null;
}

export function getStoredLanguage(): LanguageChoice | null {
  const stored = readStored(LANGUAGE_STORAGE_KEY);
  return stored === 'en' || stored === 'pt' ? stored : null;
}

export function getStoredNotifications(): NotificationPrefs {
  const raw = readStored(NOTIFICATIONS_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return { ...DEFAULT_NOTIFICATION_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function storeLanguage(language: LanguageChoice): void {
  writeStored(LANGUAGE_STORAGE_KEY, language);
}

export function storeNotifications(prefs: NotificationPrefs): void {
  writeStored(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(prefs));
}

/**
 * Whether a toast of this kind may be shown. The toast system reads this
 * before pushing; call sites that know their category check it directly.
 */
export function shouldNotify(kind: NotificationKind): boolean {
  return getStoredNotifications()[kind];
}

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

export function applyAccent(accent: AccentChoice): void {
  document.documentElement.dataset.accent = accent;
}

/**
 * Apply a theme + accent together and remember both on this device.
 * This is the single entry point the sidebar toggle and the login page
 * use: the stored choice is what ThemeSync reconciles against the server.
 */
export function applyThemeChoice(theme: ThemeChoice, accent?: AccentChoice): void {
  const nextAccent = accent ?? getStoredAccent() ?? 'mint';
  applyTheme(theme);
  applyAccent(nextAccent);
  writeStored(THEME_STORAGE_KEY, theme);
  writeStored(ACCENT_STORAGE_KEY, nextAccent);
}

/** Remember an accent choice (and apply it) without touching the theme. */
export function storeAccent(accent: AccentChoice): void {
  applyAccent(accent);
  writeStored(ACCENT_STORAGE_KEY, accent);
}
