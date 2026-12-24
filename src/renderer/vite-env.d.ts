/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface AirNoteBridge {
  platform?: NodeJS.Platform;
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  onLocked(listener: (locked: boolean) => void): () => void;
  onSystemThemeChanged(listener: (theme: 'light' | 'dark') => void): () => void;
  onLocaleChanged(listener: (locale: 'zh-CN' | 'en') => void): () => void;
  onWindowBlurChanged(listener: (blurred: boolean) => void): () => void;
  onMenuCommand(listener: (command: 'search' | 'settings' | 'paste-plain') => void): () => void;
}

interface Window {
  airnote: AirNoteBridge;
}
