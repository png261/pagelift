import { describe, expect, test } from 'bun:test';
import { cleanUrl, hostOf, resolveUrl } from './url';

describe('cleanUrl', () => {
  test('removes tracking parameters and keeps the rest', () => {
    expect(cleanUrl('https://a.com/p?id=7&utm_source=x&fbclid=abc#top')).toBe('https://a.com/p?id=7#top');
  });
  test('leaves clean URLs byte-for-byte unchanged', () => {
    expect(cleanUrl('https://a.com/p?q=a b')).toBe('https://a.com/p?q=a b');
  });
  test('ignores non-web URLs', () => {
    expect(cleanUrl('chrome://extensions/?utm_source=x')).toBe('chrome://extensions/?utm_source=x');
    expect(cleanUrl('not a url')).toBe('not a url');
  });
});

describe('resolveUrl', () => {
  test('resolves against the base', () => {
    expect(resolveUrl('b.html', 'https://a.com/x/a.html')).toBe('https://a.com/x/b.html');
    expect(resolveUrl(' /root ', 'https://a.com/x/a.html')).toBe('https://a.com/root');
    expect(resolveUrl('https://b.org/', 'https://a.com/')).toBe('https://b.org/');
  });
  test('refuses script, data and empty addresses', () => {
    for (const bad of ['', '  ', 'javascript:alert(1)', 'JavaScript:void(0)', 'data:text/html,x', 'blob:https://a.com/1']) {
      expect(resolveUrl(bad, 'https://a.com/')).toBeNull();
    }
  });
  test('a relative address with an unusable base gives null', () => {
    expect(resolveUrl('a.html', 'not a base')).toBeNull();
    expect(resolveUrl('https://ok.example/a', 'not a base')).toBe('https://ok.example/a');
  });
});

describe('hostOf', () => {
  test('drops www and survives bad input', () => {
    expect(hostOf('https://www.example.com/a')).toBe('example.com');
    expect(hostOf('http://localhost:8080/')).toBe('localhost:8080');
    expect(hostOf('nope')).toBe('');
  });
});
