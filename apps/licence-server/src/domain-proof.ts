// Asks the claimed domain for the proof, without ever reaching a private network on a customer's behalf.
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [network, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(network, prefix, 'ipv6');

export function publicAddress(address: string) {
  const family = isIP(address);
  // BlockList checks an IPv4-mapped IPv6 address against the IPv4 rules.
  return family !== 0 && !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export type ProofFetcher = (domain: string, challenge: string) => Promise<string | undefined>;

export const fetchDomainProof: ProofFetcher = async (domain, challenge) => {
  const addresses = await lookup(domain, { all: true }).catch(() => []);
  // One private address among the answers is enough to refuse; the checked address is the one contacted.
  if (!addresses.length || !addresses.every((entry) => publicAddress(entry.address))) return undefined;
  const target = addresses[0]!;
  return new Promise((resolve) => {
    const call = request({
      host: domain, servername: domain, path: '/.well-known/nassij-activation/' + challenge, timeout: 5000,
      signal: AbortSignal.timeout(8000), agent: false,
      lookup: (_name, options, callback) => {
        if (options.all) (callback as (error: null, list: unknown) => void)(null, [target]);
        else callback(null, target.address, target.family);
      },
    }, (response) => {
      let body = '';
      if (response.statusCode !== 200) return void (response.resume(), resolve(undefined));
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
        if (body.length > 100) call.destroy();
      });
      response.on('end', () => resolve(body.trim()));
      response.on('error', () => resolve(undefined));
    });
    call.on('timeout', () => call.destroy());
    call.on('error', () => resolve(undefined));
    call.on('close', () => resolve(undefined));
    call.end();
  });
};
