import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const apiOrigin = process.env.EVENTS_API_URL;
const publicOrigin = process.env.EVENT_SITE_ORIGIN;
if (!apiOrigin || !publicOrigin) throw new Error('Configure EVENTS_API_URL and EVENT_SITE_ORIGIN explicitly.');
const { renderEventDocument } = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);
const template = await fs.readFile(path.join(dist, 'event-template.html'), 'utf8');
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.html': 'text/html' };
const server = http.createServer(async (request, response) => {
  try {
    if (!['GET', 'HEAD'].includes(request.method || '')) { response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return; }
    const url = new URL(request.url || '/', publicOrigin);
    if (url.pathname.startsWith('/e/')) {
      const result = await renderEventDocument({ template, path: url.pathname, apiOrigin, publicOrigin });
      response.writeHead(result.status, result.headers); response.end(request.method === 'HEAD' ? undefined : result.html); return;
    }
    if (url.pathname === '/event-template.html' || url.pathname.startsWith('/.')) { response.writeHead(404); response.end(); return; }
    let file = path.resolve(dist, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(`${dist}${path.sep}`) && file !== dist) { response.writeHead(404); response.end(); return; }
    try { if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html'); } catch { file = path.join(dist, 'index.html'); }
    const content = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': `${mime[path.extname(file)] || 'application/octet-stream'}${path.extname(file) === '.html' ? '; charset=utf-8' : ''}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public,max-age=31536000,immutable' : 'no-cache' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch { response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); response.end('Não foi possível carregar a página.'); }
});
server.listen(Number(process.env.PORT || 5188), process.env.HOST || '127.0.0.1');
