import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { verifyLicenseKey } from './license-provider';
import { RECHECK_AFTER_MS, activateLicense, deactivate, getProState, refreshLicense } from './pro';
import { PRO_CONFIG } from './pro-config';

// These tests run outside a development build, so they see what production sees.
const store = new Map<string, unknown>();
(globalThis as unknown as { browser: unknown }).browser = {
  storage: {
    sync: {
      get: async (key: string) => (store.has(key) ? { [key]: store.get(key) } : {}),
      set: async (items: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(items)) store.set(k, v);
      },
      remove: async (keys: string[]) => {
        for (const k of keys) store.delete(k);
      },
    },
  },
};

interface Call {
  url: string;
  init: RequestInit;
}
const realFetch = globalThis.fetch;
let calls: Call[] = [];
function mockFetch(handler: (call: Call) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const granted = () => json(200, { id: 'x', status: 'granted', key: 'PAGE-1' });
const notFound = () => json(404, { error: 'ResourceNotFound', detail: 'Not found' });

beforeEach(() => {
  store.clear();
  calls = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('configuration', () => {
  test('points at Polar and holds nothing secret', () => {
    expect(PRO_CONFIG.checkoutUrl).toStartWith('https://buy.polar.sh/polar_cl_');
    expect(PRO_CONFIG.priceLabel).toBe('$9 once');
    expect(PRO_CONFIG.polar.validateUrl).toBe('https://api.polar.sh/v1/customer-portal/license-keys/validate');
    expect(JSON.stringify(PRO_CONFIG)).not.toMatch(/polar_(oat|pat|at)_|Bearer|secret|token/i);
  });
});

describe('verifyLicenseKey', () => {
  test('sends the key, organisation and benefit as JSON, with no credentials', async () => {
    mockFetch(granted);
    expect(await verifyLicenseKey('PAGE-1')).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(PRO_CONFIG.polar.validateUrl);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(calls[0]!.init.credentials).toBe('omit');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      key: 'PAGE-1',
      organization_id: '841db1f4-7f97-4282-8a31-067c508eedc2',
      benefit_id: '68ee88c3-4718-4736-bd8e-1b4c2a81d2da',
    });
  });
  test('404 is invalid', async () => {
    mockFetch(notFound);
    expect(await verifyLicenseKey('PAGE-NOPE')).toEqual({ ok: false, error: 'invalid' });
  });
  test('200 with a status other than granted is invalid', async () => {
    for (const status of ['revoked', 'disabled', undefined]) {
      mockFetch(() => json(200, { status }));
      expect(await verifyLicenseKey('PAGE-1')).toEqual({ ok: false, error: 'invalid' });
    }
  });
  test('a failed request is a network problem, not an invalid key', async () => {
    mockFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await verifyLicenseKey('PAGE-1')).toEqual({ ok: false, error: 'network' });
  });
  test('5xx, 422 and 429 are network problems', async () => {
    for (const status of [500, 502, 503, 422, 429, 401]) {
      mockFetch(() => json(status, { error: 'x' }));
      expect(await verifyLicenseKey('PAGE-1')).toEqual({ ok: false, error: 'network' });
    }
  });
  test('a 200 that is not JSON is a network problem', async () => {
    mockFetch(() => new Response('<html>proxy login</html>', { status: 200 }));
    expect(await verifyLicenseKey('PAGE-1')).toEqual({ ok: false, error: 'network' });
  });
  test('a request that hangs is aborted by the timeout', async () => {
    let aborted = false;
    mockFetch(
      ({ init }) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const started = Date.now();
    expect(await verifyLicenseKey('PAGE-1', 30)).toEqual({ ok: false, error: 'network' });
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('activateLicense', () => {
  test('a valid key is stored with the time of the check', async () => {
    mockFetch(granted);
    const before = Date.now();
    expect(await activateLicense('  PAGE-1  ')).toEqual({ ok: true });
    const license = store.get('license') as { key: string; valid: boolean; checkedAt: number };
    expect(license.key).toBe('PAGE-1');
    expect(license.valid).toBe(true);
    expect(license.checkedAt).toBeGreaterThanOrEqual(before);
    expect([...store.keys()]).toEqual(['license']);
    expect(await getProState()).toEqual({ pro: true });
  });
  test('an invalid key stores nothing', async () => {
    mockFetch(notFound);
    expect(await activateLicense('PAGE-NOPE')).toEqual({ ok: false, error: 'invalid' });
    expect(store.size).toBe(0);
    expect(await getProState()).toEqual({ pro: false });
  });
  test('a network failure stores nothing', async () => {
    mockFetch(() => json(503, {}));
    expect(await activateLicense('PAGE-1')).toEqual({ ok: false, error: 'network' });
    expect(store.size).toBe(0);
  });
  test('an empty key is refused without a request', async () => {
    mockFetch(granted);
    expect(await activateLicense('   ')).toEqual({ ok: false, error: 'empty' });
    expect(calls).toHaveLength(0);
  });
  test('the development key is an ordinary key outside a development build', async () => {
    mockFetch(notFound);
    expect(await activateLicense('DEV-PRO')).toEqual({ ok: false, error: 'invalid' });
    expect(calls).toHaveLength(1);
    expect(store.size).toBe(0);
  });
});

describe('refreshLicense', () => {
  const now = 1_800_000_000_000;
  const stale = now - RECHECK_AFTER_MS - 1;
  const recent = now - RECHECK_AFTER_MS + 60_000;

  test('no licence: nothing to do, no request', async () => {
    mockFetch(granted);
    expect(await refreshLicense(now)).toEqual({ pro: false });
    expect(calls).toHaveLength(0);
  });
  test('checked less than a day ago: no request', async () => {
    mockFetch(notFound);
    store.set('license', { key: 'PAGE-1', valid: true, checkedAt: recent });
    expect(await refreshLicense(now)).toEqual({ pro: true });
    expect(calls).toHaveLength(0);
    expect(store.get('license')).toEqual({ key: 'PAGE-1', valid: true, checkedAt: recent });
  });
  test('stale and still valid: the check time is updated', async () => {
    mockFetch(granted);
    store.set('license', { key: 'PAGE-1', valid: true, checkedAt: stale });
    expect(await refreshLicense(now)).toEqual({ pro: true });
    expect(calls).toHaveLength(1);
    expect(store.get('license')).toEqual({ key: 'PAGE-1', valid: true, checkedAt: now });
  });
  test('stale and now invalid: the licence is removed', async () => {
    mockFetch(notFound);
    store.set('license', { key: 'PAGE-1', valid: true, checkedAt: stale });
    store.set('mode', 'full');
    expect(await refreshLicense(now)).toEqual({ pro: false });
    expect([...store.keys()]).toEqual(['mode']);
    expect(await getProState()).toEqual({ pro: false });
  });
  test('stale but offline: Pro is kept and the check time is not touched', async () => {
    for (const failure of [() => json(500, {}), () => Promise.reject(new TypeError('offline'))]) {
      mockFetch(failure);
      store.set('license', { key: 'PAGE-1', valid: true, checkedAt: stale });
      expect(await refreshLicense(now)).toEqual({ pro: true });
      expect(store.get('license')).toEqual({ key: 'PAGE-1', valid: true, checkedAt: stale });
    }
  });
  test('a hand-written flag with a fake key and no check time is removed', async () => {
    mockFetch(notFound);
    store.set('license', { key: 'FAKE', valid: true });
    expect(await getProState()).toEqual({ pro: true });
    expect(await refreshLicense(now)).toEqual({ pro: false });
    expect(calls).toHaveLength(1);
    expect(store.has('license')).toBe(false);
  });
  test('a hand-written flag with a check time in the future is checked anyway', async () => {
    mockFetch(notFound);
    store.set('license', { key: 'FAKE', valid: true, checkedAt: now + 10 * RECHECK_AFTER_MS });
    expect(await refreshLicense(now)).toEqual({ pro: false });
    expect(store.has('license')).toBe(false);
  });
  test('the development key gets no special treatment outside a development build', async () => {
    mockFetch(notFound);
    store.set('license', { key: 'DEV-PRO', valid: true });
    expect(await refreshLicense(now)).toEqual({ pro: false });
  });
  test('entries without a key, or not marked valid, never give Pro', async () => {
    mockFetch(granted);
    store.set('license', { valid: true, checkedAt: recent });
    expect(await getProState()).toEqual({ pro: false });
    store.set('license', { key: 'PAGE-1', valid: 'yes', checkedAt: recent });
    expect(await getProState()).toEqual({ pro: false });
    expect(await refreshLicense(now)).toEqual({ pro: false });
    expect(store.has('license')).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('deactivate', () => {
  test('removes only the licence, including keys from earlier builds', async () => {
    store.set('license', { key: 'K', valid: true, checkedAt: 1 });
    store.set('licenseKey', 'K');
    store.set('licenseValid', true);
    store.set('mode', 'full');
    await deactivate();
    expect([...store.keys()]).toEqual(['mode']);
  });
});
