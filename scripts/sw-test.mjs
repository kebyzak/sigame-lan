// Runs the service worker against a fake Cache API and checks it serves cached media, including byte ranges.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT, 'src/client/public/sw.js'), 'utf8');

const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
const cached = { 'https://x.test/media/p/m1': () => new Response(bytes, { headers: { 'content-type': 'video/mp4' } }) };
const handlers = {};
vm.runInNewContext(code, {
  self: { addEventListener: (t, f) => (handlers[t] = f), skipWaiting() {}, clients: { claim() {} } },
  caches: { match: async (u) => cached[String(u)]?.() },
  fetch: async () => new Response('network'),
  Response,
  Headers,
  URL,
});

async function get(url, headers = {}) {
  let p = null;
  handlers.fetch({ request: new Request(url, { headers }), respondWith: (x) => (p = x) });
  return p && (await p);
}

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}`);
  if (!cond) failures++;
};
const body = async (r) => [...new Uint8Array(await r.arrayBuffer())];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

ok((await get('https://x.test/api/info')) === null, 'не-медиа запросы не перехватываются');
ok((await (await get('https://x.test/media/p/other')).text()) === 'network', 'чего нет в кэше — из сети');
const full = await get('https://x.test/media/p/m1');
ok(full.status === 200 && (await body(full)).length === 100, 'из кэша целиком');
const mid = await get('https://x.test/media/p/m1', { range: 'bytes=10-19' });
ok(mid.status === 206 && mid.headers.get('content-range') === 'bytes 10-19/100', 'Range 10-19 → 206 и Content-Range');
ok(JSON.stringify(await body(mid)) === JSON.stringify(range(10, 19)), 'Range 10-19 → нужные байты');
const open = await get('https://x.test/media/p/m1', { range: 'bytes=90-' });
ok(JSON.stringify(await body(open)) === JSON.stringify(range(90, 99)), 'Range 90- → до конца');
const big = await get('https://x.test/media/p/m1', { range: 'bytes=0-500' });
ok(big.headers.get('content-range') === 'bytes 0-99/100', 'конец за пределами файла обрезается');
const suffix = await get('https://x.test/media/p/m1', { range: 'bytes=-5' });
ok(JSON.stringify(await body(suffix)) === JSON.stringify(range(95, 99)), 'Range -5 → последние 5 байт');
ok((await get('https://x.test/media/p/m1', { range: 'bytes=200-' })).status === 416, 'начало за концом файла → 416');
ok(full.headers.get('content-type') === 'video/mp4' && mid.headers.get('content-type') === 'video/mp4', 'тип файла сохраняется');

console.log(failures ? `\n✘ Ошибок: ${failures}` : '\n✔ Все проверки пройдены');
process.exit(failures ? 1 : 0);
