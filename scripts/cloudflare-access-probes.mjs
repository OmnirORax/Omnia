// Probe distinct hosts concurrently, but keep only one request per host in flight.
// Every host/path must still pass; no redirects are followed and errors fail closed.
export const ACCESS_PROBE_CONCURRENCY = 8;

export async function auditAccessHosts(hosts, paths, { timeoutMs, onResult = () => {} }) {
  const inventory = [...hosts];
  const failures = [];
  let next = 0;
  async function worker() {
    while (next < inventory.length) {
      const host = inventory[next++];
      for (const path of paths) {
        let result;
        try {
          const response = await fetch(`https://${host}${path}`, {
            redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'Cache-Control': 'no-cache' },
          });
          const target = new URL(response.headers.get('location') ?? '', `https://${host}`);
          const protectedHost = [302, 303, 307, 308].includes(response.status) &&
            target.protocol === 'https:' && target.hostname.endsWith('.cloudflareaccess.com') &&
            target.pathname.startsWith('/cdn-cgi/access/login');
          await response.body?.cancel();
          result = { host, path, protectedHost, status: response.status };
        } catch {
          result = { host, path, protectedHost: false };
        }
        if (!result.protectedHost) failures.push(result);
        onResult(result);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(ACCESS_PROBE_CONCURRENCY, inventory.length) }, worker));
  return failures;
}
