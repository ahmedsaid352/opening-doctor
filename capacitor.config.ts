import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.chessanalyzer.coach',
  appName: 'Opening Doctor',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    // Native HTTP so the app's honest User-Agent reaches Chess.com (browsers can't set it).
    CapacitorHttp: { enabled: true },
  },
};

export default config;
