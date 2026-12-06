// Production build with Bun.
//   bun run build          → dist/         one bundle with three.js inside, works offline
//   bun run build:hosted   → dist-hosted/  three.js left out and loaded from jsDelivr through an import map,
//                                          for hosts that only accept small files or prefer a CDN
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import pkg from '../package.json';

const root = join(import.meta.dir, '..');
const hosted = process.argv.includes('--hosted');
const out = join(root, hosted ? 'dist-hosted' : 'dist');
const THREE = pkg.dependencies.three;
const CDN = `https://cdn.jsdelivr.net/npm/three@${THREE}/build`;
const EXTERNAL = ['three', 'three/webgpu', 'three/tsl'];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(root, 'src/main.ts')],
  outdir: join(out, 'assets'),
  target: 'browser',
  format: 'esm',
  minify: !hosted,
  sourcemap: hosted ? 'none' : 'linked',
  external: hosted ? EXTERNAL : [],
  naming: '[name].[ext]',
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const tag = '<script type="module" src="./src/main.ts"></script>';
let html = await Bun.file(join(root, 'index.html')).text();
if (!html.includes(tag)) throw new Error(`index.html no longer contains ${tag}`);
const importMap = hosted
  ? `<script type="importmap">${JSON.stringify({ imports: { three: `${CDN}/three.webgpu.js`, 'three/webgpu': `${CDN}/three.webgpu.js`, 'three/tsl': `${CDN}/three.tsl.js` } })}</script>\n`
  : '';
html = html.replace(tag, `${importMap}<script type="module" src="./assets/main.js"></script>`);
await Bun.write(join(out, 'index.html'), html);
await cp(join(root, 'css'), join(out, 'css'), { recursive: true });

const files = result.outputs.map(o => `${o.path.slice(out.length + 1)} ${(o.size / 1024).toFixed(0)} KB`);
console.log(`Built ${hosted ? 'hosted copy (three.js r' + THREE.split('.')[1] + ' from jsDelivr)' : 'offline bundle'} in ${out}:\n  ${files.join('\n  ')}`);
