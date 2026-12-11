import { describe, it, expect } from 'vitest';
import { getSafeReturnUrl } from '../utils/safe-return-url';

describe('getSafeReturnUrl (open-redirect guard)', () => {
  it('accepts ordinary relative paths', () => {
    expect(getSafeReturnUrl('/profile')).toBe('/profile');
    expect(getSafeReturnUrl('/tasks?filter=done')).toBe('/tasks?filter=done');
    expect(getSafeReturnUrl('/posts/abc123/edit')).toBe('/posts/abc123/edit');
  });

  it('falls back on null/empty', () => {
    expect(getSafeReturnUrl(null)).toBe('/');
    expect(getSafeReturnUrl('')).toBe('/');
    expect(getSafeReturnUrl(undefined)).toBe('/');
  });

  it('rejects absolute URLs (https/http)', () => {
    expect(getSafeReturnUrl('https://evil.example/phish')).toBe('/');
    expect(getSafeReturnUrl('http://evil.example')).toBe('/');
  });

  it('rejects protocol-relative URLs', () => {
    expect(getSafeReturnUrl('//evil.example')).toBe('/');
    expect(getSafeReturnUrl('//evil.example/path')).toBe('/');
  });

  it('rejects backslash tricks', () => {
    expect(getSafeReturnUrl('/\\evil.example')).toBe('/');
    expect(getSafeReturnUrl('/\\/evil.example')).toBe('/');
  });

  it('rejects javascript: and data: schemes', () => {
    expect(getSafeReturnUrl('javascript:alert(1)')).toBe('/');
    expect(getSafeReturnUrl('data:text/html,evil')).toBe('/');
  });

  it('rejects values with no leading slash (bare paths and hostnames)', () => {
    expect(getSafeReturnUrl('profile')).toBe('/');
    expect(getSafeReturnUrl('evil.example')).toBe('/');
  });

  it('respects a custom fallback', () => {
    expect(getSafeReturnUrl('https://evil.example', '/profile')).toBe('/profile');
  });
});
