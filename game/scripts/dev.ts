// Development server: Bun bundles index.html, its scripts (JS and TS) and its CSS on request,
// with hot reloading. Usage: bun run dev   (PORT=4000 bun run dev for another port)
import index from '../index.html';
import gpuCheck from '../gpu-check.html';

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  development: true,
  routes: { '/': index, '/gpu-check': gpuCheck },
});

console.log(`ShopPlorm Shift dev server: ${server.url}  (add ?debug for the test hook, ?webgl2 to skip WebGPU)`);
console.log(`GPU compute check: ${server.url}gpu-check`);
