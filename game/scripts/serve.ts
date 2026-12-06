// Static file server for a build: bun scripts/serve.ts [dist|dist-hosted]   (PORT=4000 for another port)
import { join, normalize } from 'node:path';

const dir = join(import.meta.dir, '..', process.argv[2] ?? 'dist');

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4173),
  async fetch(req) {
    let path = normalize(decodeURIComponent(new URL(req.url).pathname));
    if (path.endsWith('/')) path += 'index.html';
    const file = Bun.file(join(dir, path));
    if (!join(dir, path).startsWith(dir) || !(await file.exists())) return new Response('Not found', { status: 404 });
    return new Response(file);
  },
});

console.log(`Serving ${dir} at ${server.url}`);
