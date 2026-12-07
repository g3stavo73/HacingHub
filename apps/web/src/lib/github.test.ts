import { describe, expect, it } from 'vitest';
import { githubErrorMessage } from './github';

describe('githubErrorMessage', () => {
  it('explains known OAuth failures', () => {
    expect(githubErrorMessage('account_exists')).toContain('already uses this email');
    expect(githubErrorMessage('email_unavailable')).toContain('verified email');
    expect(githubErrorMessage('access_denied')).toContain('cancelled');
  });

  it('falls back to a safe generic message', () => {
    expect(githubErrorMessage('something_unknown')).toBe(
      'GitHub sign-in could not be completed. Try again.',
    );
  });
});
