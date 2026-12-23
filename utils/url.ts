// The tracking-parameter cleaner is shared with LinkLift (linklift/utils/formats.ts).
const TRACKING_EXACT = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid',
  'igshid', 'mc_cid', 'mc_eid', 'yclid', '_hsenc', '_hsmi', 'oly_anon_id', 'oly_enc_id',
  'vero_id', 'mkt_tok', 'srsltid', 'si',
]);
const TRACKING_PREFIXES = ['utm_', 'pk_', 'hsa_'];

/** Removes well-known tracking parameters. Returns the input unchanged if it is not a web URL. */
export function cleanUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return raw;

  let changed = false;
  for (const key of [...url.searchParams.keys()]) {
    const k = key.toLowerCase();
    if (TRACKING_EXACT.has(k) || TRACKING_PREFIXES.some((p) => k.startsWith(p))) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  return changed ? url.toString() : raw;
}

/** Resolves a possibly relative address against a base. Returns null for addresses that cannot be linked to. */
export function resolveUrl(raw: string, baseUrl: string): string | null {
  const value = raw.trim();
  if (!value || /^(javascript|data|vbscript|blob):/i.test(value)) return null;
  try {
    return new URL(value, baseUrl).href;
  } catch {
    return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : null;
  }
}

export function hostOf(url: string): string {
  try {
    const { host, protocol } = new URL(url);
    return host.replace(/^www\./, '') || protocol.replace(':', '');
  } catch {
    return '';
  }
}
