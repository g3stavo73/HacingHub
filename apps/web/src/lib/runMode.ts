export type RunMode = 'cli' | 'app' | 'web';

const RUN_MODE_KEY = 'hacinghub.run-mode';

export const RUN_MODE_LABEL: Record<RunMode, string> = {
  cli: 'CLI',
  app: 'App',
  web: 'Web',
};

export function getRunMode(): RunMode | null {
  try {
    const value = localStorage.getItem(RUN_MODE_KEY);
    return value === 'cli' || value === 'app' || value === 'web' ? value : null;
  } catch {
    return null;
  }
}

export function setRunMode(mode: RunMode): void {
  try {
    localStorage.setItem(RUN_MODE_KEY, mode);
  } catch {
    // Storage unavailable: the choice still applies for this visit.
  }
}
