import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hacinghub.app',
  appName: 'HacingHub',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
