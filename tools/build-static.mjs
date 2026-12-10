import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectPublicFiles, workerSource } from '../server.mjs';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));

export async function buildStatic({ root = projectRoot, out = resolve(root, 'dist') } = {}) {
  if (resolve(out) === resolve(root)) throw new Error('Refusing to build into the project root.');
  await rm(out, { recursive: true, force: true });
  const files = await collectPublicFiles(root);
  for (const filename of files) {
    await mkdir(dirname(resolve(out, filename)), { recursive: true });
    await cp(resolve(root, filename), resolve(out, filename));
  }
  const sw = await workerSource(root);
  const offline = JSON.parse(sw.split('\n')[0].slice(16, -1));
  await writeFile(resolve(out, 'sw.js'), sw);
  await writeFile(resolve(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  return { out, version: offline.version, files: files.length + 2, bytes: offline.assets.reduce((total, asset) => total + asset.bytes, 0) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await buildStatic();
  console.log(`Static build ready in ${result.out}`);
  console.log(`Version ${result.version} · ${result.files} files · ${(result.bytes / 1048576).toFixed(1)} MB offline bundle`);
}
