import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const python = fs.existsSync(path.join(root, 'services/ai-worker/.venv/bin/python'))
  ? path.join(root, 'services/ai-worker/.venv/bin/python')
  : 'python3';

const env = {
  ...process.env,
  PORT: process.env.PORT ?? '12000',
  ASPNETCORE_URLS: process.env.ASPNETCORE_URLS ?? 'http://0.0.0.0:12001',
  HACINGHUB_API_ORIGIN: process.env.HACINGHUB_API_ORIGIN ?? 'http://127.0.0.1:12000',
  HACINGHUB_DATA_DIR: process.env.HACINGHUB_DATA_DIR ?? path.join(root, 'data'),
  HACINGHUB_AI_WORKER_URL: process.env.HACINGHUB_AI_WORKER_URL ?? 'http://127.0.0.1:12100',
  HACINGHUB_POLICY_ENGINE_URL: process.env.HACINGHUB_POLICY_ENGINE_URL ?? 'http://127.0.0.1:12300',
  POLICY_ENGINE_URL: process.env.POLICY_ENGINE_URL ?? 'http://127.0.0.1:12300',
  AI_WORKER_PORT: process.env.AI_WORKER_PORT ?? '12100',
};

const webBuild = spawnSync('npm', ['run', 'build', '-w', '@hacinghub/web'], {
  cwd: root,
  env,
  stdio: 'inherit',
});
if (webBuild.status !== 0) {
  process.stderr.write('Web build failed; cannot start the ASP.NET web host.\n');
  process.exit(webBuild.status ?? 1);
}

const services = [
  {
    name: 'worker',
    command: python,
    args: ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', env.AI_WORKER_PORT],
    cwd: path.join(root, 'services/ai-worker'),
  },
  {
    name: 'policy',
    command: 'dotnet',
    args: ['run', '--project', 'HacingHub.PolicyEngine.csproj', '--no-launch-profile'],
    cwd: path.join(root, 'services/policy-engine'),
  },
  {
    name: 'gateway',
    command: 'php',
    args: ['-S', '127.0.0.1:12200', '-t', 'public'],
    cwd: path.join(root, 'services/provider-gateway'),
  },
  {
    name: 'api',
    command: 'npm',
    args: ['run', 'dev', '-w', '@hacinghub/api'],
    cwd: root,
  },
  {
    name: 'webhost',
    command: 'dotnet',
    args: ['run', '--project', 'services/web-host/HacingHub.WebHost.csproj', '--no-launch-profile'],
    cwd: root,
    env: {
      ASPNETCORE_URLS: env.ASPNETCORE_URLS,
      HACINGHUB_API_ORIGIN: env.HACINGHUB_API_ORIGIN,
    },
  },
  {
    name: 'web-hmr',
    command: 'npm',
    args: ['run', 'dev', '-w', '@hacinghub/web'],
    cwd: root,
  },
];

const children = [];
let shuttingDown = false;

function prefix(name, chunk) {
  for (const line of chunk.toString().split(/\r?\n/)) {
    if (line.trim()) process.stdout.write(`[${name}] ${line}\n`);
  }
}

for (const service of services) {
  const child = spawn(service.command, service.args, {
    cwd: service.cwd,
    env: { ...env, ...service.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push({ name: service.name, child });
  child.stdout.on('data', (chunk) => prefix(service.name, chunk));
  child.stderr.on('data', (chunk) => prefix(service.name, chunk));
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      process.stderr.write(`[${service.name}] exited (${signal ?? code})\n`);
      shutdown(code ?? 1);
    }
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => {
    for (const { child } of children) {
      if (!child.killed) child.kill('SIGKILL');
    }
    process.exit(code);
  }, 2500).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

process.stdout.write(
  [
    'HacingHub development stack',
    '  web       http://localhost:12001   (ASP.NET, built React bundle)',
    '  web dev   http://localhost:12003   (Vite HMR, proxied API)',
    '  api       http://localhost:12000',
    '  worker    http://127.0.0.1:12100',
    '  gateway   http://127.0.0.1:12200',
    '  policy    http://127.0.0.1:12300',
    '',
  ].join('\n'),
);
