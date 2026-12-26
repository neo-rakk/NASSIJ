// ACTIVATION-001 — one spelling per domain. The port and a leading "www." do not make a second domain.
const label = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export function canonicalDomain(input: string, allowLoopback = false): string | undefined {
  let url: URL;
  try {
    url = new URL(input.includes('://') ? input : 'https://' + input);
  } catch {
    return undefined;
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return undefined;
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  const loopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (loopback) return allowLoopback ? host : undefined;
  if (url.protocol !== 'https:') return undefined;
  const labels = host.split('.');
  // Addresses are not domains: a numeric last label covers every IPv4 spelling the URL parser normalises.
  if (host.length > 253 || labels.length < 2 || !labels.every((part) => label.test(part)) ||
    /^\d+$/.test(labels.at(-1)!)) return undefined;
  return host;
}
