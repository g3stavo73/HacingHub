import fs from 'node:fs';
import path from 'node:path';

const site = path.resolve('site');
fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(path.join(site, 'app'), { recursive: true });
fs.mkdirSync(path.join(site, 'assets'), { recursive: true });
fs.cpSync('apps/web/dist', path.join(site, 'app'), { recursive: true });
fs.cpSync('docs/pages', site, { recursive: true });
fs.cpSync('docs/assets', path.join(site, 'assets'), { recursive: true });
console.log(`Pages site assembled in ${site}`);
