import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };

function isPublicFile(filename) {
  if (['index.html', 'manifest.webmanifest', 'sw.js'].includes(filename)) return true;
  if (!/^(assets|css|js|vendor)\//.test(filename)) return false;
  if (filename.split('/').some((part) => part.startsWith('.'))) return false;
  if (/^assets\/audio\/(candidates|original)\//.test(filename)) return false;
  return Object.hasOwn(types, extname(filename));
}

export async function collectPublicFiles(root) {
  const paths = ['index.html', 'manifest.webmanifest'];
  async function collect(folder) {
    for (const entry of await readdir(resolve(root, folder), { withFileTypes: true })) {
      const filename = `${folder}/${entry.name}`;
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) await collect(filename);
      else if (entry.isFile() && isPublicFile(filename)) paths.push(filename);
    }
  }
  for (const folder of ['assets', 'css', 'js', 'vendor']) await collect(folder);
  return paths.sort();
}

export async function workerSource(root) {
  const paths = await collectPublicFiles(root);
  const assets = [];
  for (const filename of paths) {
    const content = await readFile(resolve(root, filename));
    assets.push({ url: `/${filename}`, bytes: content.length, integrity: `sha256-${createHash('sha256').update(content).digest('base64')}` });
  }
  const source = await readFile(resolve(root, 'sw.js'), 'utf8');
  const version = createHash('sha256').update(JSON.stringify(assets)).update(source).digest('hex').slice(0, 20);
  return `const OFFLINE = ${JSON.stringify({ version, assets })};\n${source}`;
}

export function createGameServer({ root = projectRoot, tls, lan } = {}) {
  const handler = async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      const filename = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
      let content;
      let type = types[extname(filename)];
      if (filename === 'lan-setup.json' && lan) {
        content = Buffer.from(JSON.stringify(lan));
      } else if (filename === 'local-ca.cer' && lan) {
        content = await readFile(resolve(root, '.local/ca.cer'));
        type = 'application/x-x509-ca-cert';
        res.setHeader('Content-Disposition', 'attachment; filename="Tianbao-Local-CA.cer"');
      } else {
        if (!isPublicFile(filename)) {
          res.writeHead(403).end('Forbidden');
          return;
        }
        const path = await realpath(resolve(root, filename));
        if (!path.startsWith(root + sep) || !isPublicFile(relative(root, path)) || !(await stat(path)).isFile()) {
          res.writeHead(403).end('Forbidden');
          return;
        }
        content = filename === 'sw.js' ? Buffer.from(await workerSource(root)) : await readFile(path);
      }
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': content.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
      });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      const status = error.code === 'ENOENT' ? 404 : error instanceof URIError ? 400 : 500;
      if (status === 500) console.error(error);
      res.writeHead(status).end(status === 404 ? 'Not found' : 'Unable to serve request');
    }
  };
  return tls ? https.createServer(tls, handler) : http.createServer(handler);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 4175);
  if (process.argv.includes('--lan')) {
    const lan = JSON.parse(await readFile(resolve(projectRoot, '.local/lan.json'), 'utf8'));
    const tls = {
      key: await readFile(resolve(projectRoot, '.local/server.key')),
      cert: await readFile(resolve(projectRoot, '.local/server.crt')),
    };
    createGameServer({ lan }).listen(port, lan.host, () => console.log(`Certificate setup: http://${lan.host}:${port}/`));
    createGameServer({ tls, lan }).listen(lan.port, lan.host, () => console.log(`Private LAN PWA: ${lan.origin}/`));
  } else {
    const host = process.env.HOST || '127.0.0.1';
    createGameServer().listen(port, host, () => console.log(`恬宝快跑! preview: http://${host}:${port}`));
  }
}
