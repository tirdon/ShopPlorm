// Development server: Bun bundles index.html, its scripts (JS and TS) and its CSS on request,
// with hot reloading. Usage: bun run dev   (PORT=4000 bun run dev for another port)
import index from '../index.html';

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  development: true,
  routes: { '/': index },
});

console.log(`ShopPlorm Shift dev server: ${server.url}  (add ?debug for the test hook, ?webgl2 to skip WebGPU)`);
