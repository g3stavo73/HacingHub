import { describe, expect, it } from 'vitest';
import { assertPublicHttpUrl, isPrivateAddress } from '../src/tools/httpFetch.js';

describe('HTTP fetch address guard', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ])('blocks private address %s', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it('rejects private and local HTTP URLs before fetching', async () => {
    await expect(assertPublicHttpUrl('http://127.0.0.1/')).rejects.toThrow(/private/i);
    await expect(assertPublicHttpUrl('http://[::1]/')).rejects.toThrow(/private/i);
    await expect(assertPublicHttpUrl('http://[::ffff:127.0.0.1]/')).rejects.toThrow(/private/i);
    await expect(assertPublicHttpUrl('http://[::ffff:7f00:1]/')).rejects.toThrow(/private/i);
    await expect(assertPublicHttpUrl('http://localhost/')).rejects.toThrow(/local/i);
  });

  it('rejects non-HTTP schemes', async () => {
    await expect(assertPublicHttpUrl('file:///etc/passwd')).rejects.toThrow(/http/i);
    await expect(assertPublicHttpUrl('ftp://example.com/')).rejects.toThrow(/http/i);
  });
});
