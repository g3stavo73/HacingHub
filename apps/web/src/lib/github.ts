const GITHUB_ERRORS: Record<string, string> = {
  access_denied: 'GitHub sign-in was cancelled.',
  account_exists:
    'An account already uses this email. Sign in to that account first, then connect GitHub from Settings.',
  email_unavailable:
    'GitHub did not return a verified email. Add a verified email to GitHub or sign in with a password.',
  github_already_linked: 'That GitHub account is already connected to another HacingHub account.',
  account_missing: 'The HacingHub account for this GitHub sign-in no longer exists.',
  not_configured: 'GitHub sign-in is not configured on this server.',
  exchange_failed: 'GitHub authorization could not be completed. Try again.',
  missing_code: 'GitHub returned no authorization code. Try again.',
  github_denied: 'GitHub declined the authorization request.',
};

export function githubErrorMessage(code: string): string {
  return GITHUB_ERRORS[code] ?? 'GitHub sign-in could not be completed. Try again.';
}

const BINDING_KEY = 'hacinghub.githubBinding';

export function readGithubBinding(): string | null {
  return sessionStorage.getItem(BINDING_KEY);
}

export function getGithubBinding(): string {
  const existing = readGithubBinding();
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const binding = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(BINDING_KEY, binding);
  return binding;
}
