import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { hostname, networkInterfaces } from 'node:os';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.umask(0o077);
const root = fileURLToPath(new URL('..', import.meta.url));
const interfaces = networkInterfaces();
const addresses = [...(interfaces.en0 || []), ...Object.values(interfaces).flat()].filter((entry) => entry.family === 'IPv4' && !entry.internal);
const host = process.argv[2] || addresses.find((entry) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address))?.address;
if (isIP(host || '') !== 4 || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) throw new Error('Provide the Mac private LAN IPv4 address: npm run setup:https -- 192.168.x.x');
const port = Number(process.env.HTTPS_PORT || 4176);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid HTTPS_PORT');
const localName = `${hostname().split('.')[0].replace(/[^a-zA-Z0-9-]/g, '-')}.local`;
const folder = resolve(root, '.local');
await mkdir(folder, { recursive: true, mode: 0o700 });
const path = (name) => resolve(folder, name);
const run = (...args) => {
  const result = spawnSync('openssl', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
};

let caExists = false;
try {
  await readFile(path('ca.crt'));
  caExists = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (caExists) {
  await readFile(path('ca.key'));
} else {
  await writeFile(path('ca.cnf'), `[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ca\n[dn]\nCN=Tianbao Home LAN CA\n[ca]\nbasicConstraints=critical,CA:true,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\nnameConstraints=critical,permitted;DNS:localhost,permitted;DNS:${localName},permitted;IP:192.168.0.0/255.255.0.0,permitted;IP:10.0.0.0/255.0.0.0,permitted;IP:172.16.0.0/255.240.0.0,permitted;IP:127.0.0.1/255.255.255.255\n`);
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '3650', '-config', path('ca.cnf'), '-keyout', path('ca.key'), '-out', path('ca.crt'));
}
await writeFile(path('server.cnf'), `[req]\nprompt=no\ndistinguished_name=dn\n[dn]\nCN=${host}\n[server]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:${host},IP:127.0.0.1,DNS:localhost,DNS:${localName}\n`);
run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-config', path('server.cnf'), '-keyout', path('server.key'), '-out', path('server.csr'));
run('x509', '-req', '-in', path('server.csr'), '-CA', path('ca.crt'), '-CAkey', path('ca.key'), '-CAcreateserial', '-days', '365', '-sha256', '-extfile', path('server.cnf'), '-extensions', 'server', '-out', path('server.crt'));
run('x509', '-in', path('ca.crt'), '-outform', 'DER', '-out', path('ca.cer'));
run('verify', '-CAfile', path('ca.crt'), path('server.crt'));
const fingerprint = run('x509', '-in', path('ca.crt'), '-noout', '-fingerprint', '-sha256').split('=').at(-1);
const config = { host, port, origin: `https://${host}:${port}`, fingerprint };
await writeFile(path('lan.json'), JSON.stringify(config, null, 2));
console.log(`LAN HTTPS prepared: ${config.origin}/\nPublic CA certificate: ${path('ca.cer')}\nSHA-256: ${fingerprint}\nStart with npm run start:lan. No system trust settings were changed.`);
