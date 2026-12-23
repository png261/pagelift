import { PRO_CONFIG } from './pro-config';

export interface LicenseCheck {
  ok: boolean;
  /** 'invalid': the key is wrong or revoked. 'network': the check could not be made. */
  error?: 'invalid' | 'network';
}

export const LICENSE_TIMEOUT_MS = 8000;

/**
 * The only place that talks to the payment provider, and the only network request the extension makes.
 * Sends the licence key to Polar's public validation endpoint. No access token is involved.
 *
 *  - HTTP 200 with status "granted": valid.
 *  - HTTP 404, or 200 with any other status: invalid (wrong, revoked or disabled).
 *  - Anything else (offline, timeout, 5xx, 422, 429): the check could not be made, which is not "invalid".
 */
export async function verifyLicenseKey(key: string, timeoutMs = LICENSE_TIMEOUT_MS): Promise<LicenseCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(PRO_CONFIG.polar.validateUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key,
        organization_id: PRO_CONFIG.polar.organizationId,
        benefit_id: PRO_CONFIG.polar.benefitId,
      }),
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    if (response.status === 404) return { ok: false, error: 'invalid' };
    if (response.status !== 200) return { ok: false, error: 'network' };
    const body = (await response.json()) as { status?: unknown } | null;
    return body?.status === 'granted' ? { ok: true } : { ok: false, error: 'invalid' };
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
