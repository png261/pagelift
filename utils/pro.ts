import { verifyLicenseKey } from './license-provider';

export interface ProState {
  pro: boolean;
}

/** What is kept in browser.storage.sync under "license". Nothing else about the licence is stored. */
export interface StoredLicense {
  key: string;
  valid: boolean;
  /** When the key was last confirmed by the licence server, in milliseconds since the epoch. */
  checkedAt?: number;
}

const KEY = 'license';
/** Keys used by earlier builds; removed together with the licence. */
const OLD_KEYS = ['licenseKey', 'licenseValid'];
export const RECHECK_AFTER_MS = 24 * 60 * 60 * 1000;

async function readLicense(): Promise<StoredLicense | null> {
  try {
    const stored = (await browser.storage.sync.get(KEY))[KEY] as Partial<StoredLicense> | undefined;
    if (!stored || typeof stored.key !== 'string' || stored.key === '') return null;
    return {
      key: stored.key,
      valid: stored.valid === true,
      checkedAt: typeof stored.checkedAt === 'number' ? stored.checkedAt : undefined,
    };
  } catch {
    return null;
  }
}

export async function getProState(): Promise<ProState> {
  const license = await readLicense();
  return { pro: license?.valid === true };
}

export async function activateLicense(key: string): Promise<{ ok: boolean; error?: string }> {
  const licenseKey = key.trim();
  if (!licenseKey) return { ok: false, error: 'empty' };

  let result: { ok: boolean; error?: string };
  if (import.meta.env.DEV && licenseKey === 'DEV-PRO') {
    // Development builds only, so that the Pro features can be tested. Removed from production bundles.
    result = { ok: true };
  } else {
    result = await verifyLicenseKey(licenseKey);
  }
  if (result.ok) {
    const license: StoredLicense = { key: licenseKey, valid: true, checkedAt: Date.now() };
    await browser.storage.sync.set({ [KEY]: license });
  }
  return result;
}

export async function deactivate(): Promise<void> {
  await browser.storage.sync.remove([KEY, ...OLD_KEYS]);
}

/**
 * Confirms a stored licence with the licence server when it has not been checked for a day,
 * or has never been checked (which is also what a hand-written entry looks like).
 *  - still valid: the check time is updated;
 *  - invalid or revoked: the licence is removed;
 *  - the server cannot be reached: nothing changes, so Pro keeps working offline.
 */
export async function refreshLicense(now = Date.now()): Promise<ProState> {
  const license = await readLicense();
  if (!license) return { pro: false };
  if (!license.valid) {
    await deactivate();
    return { pro: false };
  }
  if (import.meta.env.DEV && license.key === 'DEV-PRO') return { pro: true };
  const fresh = license.checkedAt !== undefined && license.checkedAt <= now && now - license.checkedAt < RECHECK_AFTER_MS;
  if (fresh) return { pro: true };

  const result = await verifyLicenseKey(license.key);
  if (result.ok) {
    await browser.storage.sync.set({ [KEY]: { ...license, checkedAt: now } });
    return { pro: true };
  }
  if (result.error === 'invalid') {
    await deactivate();
    return { pro: false };
  }
  return { pro: true };
}
