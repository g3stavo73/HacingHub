import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'apps/web/dist');
let failures = 0;

function check(condition, label) {
  if (condition) {
    process.stdout.write(`  ok   ${label}\n`);
  } else {
    failures += 1;
    process.stdout.write(`  FAIL ${label}\n`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  process.stderr.write('apps/web/dist is missing. Run `npm run build -w @hacinghub/web` first.\n');
  process.exit(1);
}

const build = spawnSync(
  'dotnet',
  ['build', 'services/web-host/HacingHub.WebHost.csproj', '-c', 'Release', '--nologo'],
  { cwd: root, stdio: 'ignore' },
);
if (build.status !== 0) {
  process.stderr.write('ASP.NET web host build failed.\n');
  process.exit(build.status ?? 1);
}

const backend = http.createServer((request, response) => {
  if (request.url === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, stub: true }));
    return;
  }

  if (request.url === '/api/stream') {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    response.write('event: delta\ndata: {"text":"hi"}\n\n');
    setTimeout(() => {
      response.write('event: done\ndata: {"ok":true}\n\n');
      response.end();
    }, 20);
    return;
  }

  if (request.url === '/api/echo') {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          method: request.method,
          body: Buffer.concat(chunks).toString('utf8'),
          forwarded: request.headers['x-test'] ?? null,
          forwardedFor: request.headers['x-forwarded-for'] ?? null,
        }),
      );
    });
    return;
  }

  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'not_found' }));
});

await new Promise((resolve, reject) => {
  backend.once('error', reject);
  backend.listen(0, '127.0.0.1', resolve);
});
const backendPort = backend.address().port;

const host = spawn(
  'dotnet',
  ['run', '--project', 'services/web-host/HacingHub.WebHost.csproj', '-c', 'Release', '--no-build', '--no-launch-profile'],
  {
    cwd: root,
    env: {
      ...process.env,
      ASPNETCORE_URLS: 'http://127.0.0.1:0',
      HACINGHUB_API_ORIGIN: `http://127.0.0.1:${backendPort}`,
      HACINGHUB_WEB_ROOT: dist,
    },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);

let hostOutput = '';
const hostOrigin = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    reject(new Error(`Timed out waiting for the web host.\n${hostOutput}`));
  }, 30_000);

  const inspect = (chunk) => {
    hostOutput += chunk.toString();
    const match = hostOutput.match(/Now listening on: (http:\/\/\S+)/);
    if (match) {
      clearTimeout(timer);
      resolve(match[1].replace(/\/$/, ''));
    }
  };

  host.stdout.on('data', inspect);
  host.stderr.on('data', inspect);
  host.once('exit', (code) => {
    clearTimeout(timer);
    reject(new Error(`Web host exited with ${code}.\n${hostOutput}`));
  });
});

async function stopHost() {
  if (host.exitCode !== null) return;
  try {
    process.kill(-host.pid, 'SIGTERM');
  } catch {
    host.kill('SIGTERM');
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  try {
    process.kill(-host.pid, 'SIGKILL');
  } catch {
    host.kill('SIGKILL');
  }
}

try {
  const rootResponse = await fetch(`${hostOrigin}/`);
  const rootHtml = await rootResponse.text();
  check(rootResponse.status === 200, 'serves the built React index');
  check(rootResponse.headers.get('content-type')?.includes('text/html'), 'index has an HTML content type');
  check(rootHtml.includes('<div id="root">'), 'index contains the React mount point');
  check(rootResponse.headers.get('x-content-type-options') === 'nosniff', 'sets nosniff');
  check(rootResponse.headers.get('x-frame-options') === 'DENY', 'denies framing');
  check(rootResponse.headers.get('cache-control') === 'no-cache', 'does not cache the shell');

  const assetPath = rootHtml.match(/assets\/index-[^"]+\.js/)?.[0];
  assert(assetPath, 'index did not reference a JavaScript bundle');
  const assetResponse = await fetch(`${hostOrigin}/${assetPath}`);
  check(assetResponse.status === 200, 'serves hashed assets');
  check(
    assetResponse.headers.get('cache-control') === 'public,max-age=31536000,immutable',
    'marks hashed assets immutable',
  );
  await assetResponse.arrayBuffer();

  const fallback = await fetch(`${hostOrigin}/systems/ags_test/deep-link`);
  const fallbackHtml = await fallback.text();
  check(fallback.status === 200, 'SPA fallback answers deep links');
  check(fallbackHtml.includes('<div id="root">'), 'SPA fallback returns the React shell');

  const echo = await fetch(`${hostOrigin}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test': 'forwarded' },
    body: JSON.stringify({ hello: 'world' }),
  });
  const echoed = await echo.json();
  check(echo.status === 200, 'proxies API POST requests');
  check(echoed.method === 'POST', 'preserves the request method');
  check(echoed.body === '{"hello":"world"}', 'preserves the request body');
  check(echoed.forwarded === 'forwarded', 'forwards request headers');
  check(typeof echoed.forwardedFor === 'string' && echoed.forwardedFor.length > 0, 'adds X-Forwarded-For');

  const missing = await fetch(`${hostOrigin}/api/missing`);
  check(missing.status === 404, 'preserves backend error status');
  check((await missing.json()).error === 'not_found', 'preserves backend error body');

  const stream = await fetch(`${hostOrigin}/api/stream`);
  const streamText = await stream.text();
  check(stream.status === 200, 'proxies SSE responses');
  check(stream.headers.get('content-type')?.includes('text/event-stream'), 'preserves the SSE content type');
  check(streamText.includes('event: delta') && streamText.includes('"hi"'), 'forwards SSE delta events');
  check(streamText.includes('event: done'), 'forwards the SSE terminal event');

  const health = await fetch(`${hostOrigin}/webhost/health`).then((response) => response.json());
  check(health.ok === true && health.apiOnline === true, 'reports host and API health');
  check(health.service === 'hacinghub-web-host', 'identifies the web host service');

  await new Promise((resolve) => backend.close(resolve));
  const down = await fetch(`${hostOrigin}/api/echo`, { method: 'POST', body: '{}' });
  const downBody = await down.json();
  check(down.status === 502, 'returns 502 when the API is unreachable');
  check(downBody.error === 'backend_unreachable', 'reports backend_unreachable');
} finally {
  await stopHost();
}

if (failures > 0) {
  process.stderr.write(`${failures} web host check(s) failed.\n`);
  process.exit(1);
}

process.stdout.write('ASP.NET web host checks passed.\n');
