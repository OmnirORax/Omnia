// Probe distinct hosts concurrently, but keep only one request per host in flight.
// Every host/path must still pass; no redirects are followed and errors fail closed.
export const ACCESS_PROBE_CONCURRENCY = 8;
const MAX_ATTEMPTS = 3;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function auditAccessHosts(hosts, paths, { timeoutMs, onResult = () => {} }) {
  const inventory = [...hosts];
  const failures = [];
  let next = 0;
  async function worker() {
    while (next < inventory.length) {
      const host = inventory[next++];
      for (const path of paths) {
        let result;
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
          let response;
          try {
            response = await fetch(`https://${host}${path}`, {
              redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'Cache-Control': 'no-cache' },
            });
            const target = new URL(response.headers.get('location') ?? '', `https://${host}`);
            const protectedHost = [302, 303, 307, 308].includes(response.status) &&
              target.protocol === 'https:' && target.hostname.endsWith('.cloudflareaccess.com') &&
              target.pathname.startsWith('/cdn-cgi/access/login');
            result = { host, path, protectedHost, status: response.status };
            // Never retry or override an observed HTTP response that fails the gate.
            await response.body?.cancel().catch(() => {});
            break;
          } catch (error) {
            result = { host, path, protectedHost: false };
            const reason = error?.cause?.code ?? error?.name ?? 'UnknownError';
            console.error(`Access probe ${host}${path}: attempt ${attempt}/${MAX_ATTEMPTS} failed (${reason}).`);
            // Only retry transport failures, never an invalid response or redirect.
            if (response || attempt === MAX_ATTEMPTS) break;
            await sleep(250 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
          }
        }
        if (!result.protectedHost) failures.push(result);
        onResult(result);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(ACCESS_PROBE_CONCURRENCY, inventory.length) }, worker));
  return failures;
}
