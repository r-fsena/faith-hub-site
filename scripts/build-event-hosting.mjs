import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validatedOrigin(value, name, allowLocal) {
  if (!value) throw new Error(`Configure ${name} explicitly.`);
  const url = new URL(value);
  const local = allowLocal && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error(`${name} must be an HTTPS URL without credentials, query or fragment.`);
  if (name === 'EVENT_SITE_ORIGIN' && url.pathname !== '/') throw new Error('EVENT_SITE_ORIGIN must not contain a path.');
  return url.href.replace(/\/$/, '');
}

/** Build-only adapter: public configuration only; no cloud operations or secrets. */
export async function buildEventHosting({ rootDir = projectRoot, outputDir = path.join(rootDir, '.amplify-hosting'), apiOrigin, publicOrigin, clientApiOrigin, allowLocal = false } = {}) {
  const api = validatedOrigin(apiOrigin, 'EVENTS_API_URL', allowLocal);
  const site = validatedOrigin(publicOrigin, 'EVENT_SITE_ORIGIN', allowLocal);
  const clientApi = validatedOrigin(clientApiOrigin, 'VITE_EVENTS_API_URL', allowLocal);
  if (clientApi !== api) throw new Error('Client and SSR Events API origins differ.');
  const output = path.resolve(outputDir);
  if (output === path.resolve(rootDir) || !path.basename(output).startsWith('.amplify-hosting'))
    throw new Error('Use an isolated .amplify-hosting output directory.');
  await fs.access(path.join(rootDir, 'dist/event-template.html'));
  await fs.access(path.join(rootDir, 'dist-ssr/entry-server.js'));
  await fs.rm(output, { recursive: true, force: true });
  const compute = path.join(output, 'compute/default');
  await fs.mkdir(path.join(compute, 'dist'), { recursive: true });
  await fs.cp(path.join(rootDir, 'dist'), path.join(output, 'static'), { recursive: true });
  // The raw template is private to the renderer. Amplify redirects live on the app.
  await fs.rm(path.join(output, 'static/event-template.html'));
  await fs.rm(path.join(output, 'static/_redirects'), { force: true });
  await fs.copyFile(path.join(rootDir, 'dist/event-template.html'), path.join(compute, 'dist/event-template.html'));
  await fs.copyFile(path.join(rootDir, 'event-server.mjs'), path.join(compute, 'event-server.mjs'));
  // Bundle the compiled renderer and its locked dependencies; no node_modules or
  // files outside compute/default may be required by the deployed process.
  await build({ root: rootDir, configFile: false, envFile: false, logLevel: 'warn',
    build: { ssr: path.join(rootDir, 'dist-ssr/entry-server.js'), outDir: path.join(compute, 'dist-ssr'), emptyOutDir: true, minify: false,
      rollupOptions: { output: { entryFileNames: 'entry-server.js' } } }, ssr: { noExternal: true } });
  await fs.writeFile(path.join(compute, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2) + '\n');
  await fs.writeFile(path.join(compute, 'runtime-config.json'), JSON.stringify({ apiOrigin: api, publicOrigin: site }, null, 2) + '\n');
  await fs.writeFile(path.join(compute, 'server.mjs'), `import fs from 'node:fs/promises';\nconst config = JSON.parse(await fs.readFile(new URL('./runtime-config.json', import.meta.url), 'utf8'));\nprocess.env.EVENTS_API_URL = config.apiOrigin;\nprocess.env.EVENT_SITE_ORIGIN = config.publicOrigin;\nprocess.env.PORT ||= '3000';\nprocess.env.HOST ||= '0.0.0.0';\nawait import('./event-server.mjs');\n`);
  const manifest = { version: 1, routes: [
    { path: '/e/*', target: { kind: 'Compute', src: 'default' } },
    { path: '/assets/*', target: { kind: 'Static', cacheControl: 'public,max-age=31536000,immutable' } },
    { path: '/*', target: { kind: 'Static' } },
  ], computeResources: [{ name: 'default', runtime: 'nodejs22.x', entrypoint: 'server.mjs' }], framework: { name: 'faith-hubs-vite', version: '1.0.0' } };
  await fs.writeFile(path.join(output, 'deploy-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  let bytes = 0;
  async function measure(directory) { for (const entry of await fs.readdir(directory, { withFileTypes: true })) { const file = path.join(directory, entry.name); if (entry.isDirectory()) await measure(file); else bytes += (await fs.stat(file)).size; } }
  await measure(compute);
  if (bytes > 220 * 1024 * 1024) throw new Error('Amplify compute bundle exceeds 220 MB.');
  return { outputDir: output, computeBytes: bytes, manifest };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const result = await buildEventHosting({ apiOrigin: process.env.EVENTS_API_URL, publicOrigin: process.env.EVENT_SITE_ORIGIN, clientApiOrigin: process.env.VITE_EVENTS_API_URL });
    console.log(`Amplify Hosting package ready (${result.computeBytes} compute bytes). No cloud changes performed.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
