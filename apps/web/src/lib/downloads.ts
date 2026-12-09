export const RELEASES_PAGE = 'https://github.com/g3stavo73/HacingHub/releases/latest';
export const CLI_DOCS = 'https://github.com/g3stavo73/HacingHub/blob/main/docs/cli.md';
export const CLI_SOURCE_ZIP = 'https://github.com/g3stavo73/HacingHub/archive/refs/heads/main.zip';

const asset = (name: string) => `${RELEASES_PAGE}/download/${name}`;

export const APP_DOWNLOADS = {
  windows: {
    label: 'Windows',
    detail: 'x64 portable zip · local server included',
    url: asset('HacingHub-win32-x64.zip'),
  },
  linux: {
    label: 'Linux',
    detail: 'x64 portable zip · local server included',
    url: asset('HacingHub-linux-x64.zip'),
  },
  macArm: {
    label: 'macOS · Apple silicon',
    detail: 'arm64 portable zip · unsigned',
    url: asset('HacingHub-darwin-arm64.zip'),
  },
  macIntel: {
    label: 'macOS · Intel',
    detail: 'x64 portable zip · unsigned',
    url: asset('HacingHub-darwin-x64.zip'),
  },
  android: {
    label: 'Android',
    detail: 'Debug-signed APK · sideload only',
    url: asset(`HacingHub-android-${__HACINGHUB_VERSION__}-debug.apk`),
  },
} as const;
