import { contextBridge, ipcRenderer } from 'electron';

function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

function subscribe<T = unknown>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T) => {
    listener(payload);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

contextBridge.exposeInMainWorld('airnote', {
  platform: process.platform,
  invoke,
  onLocked: (listener: (locked: boolean) => void) => subscribe<boolean>('privacy:locked', listener),
  onSystemThemeChanged: (listener: (theme: 'light' | 'dark') => void) =>
    subscribe<'light' | 'dark'>('system:theme-changed', listener),
  onLocaleChanged: (listener: (locale: 'zh-CN' | 'en') => void) =>
    subscribe<'zh-CN' | 'en'>('system:locale-changed', listener),
  onWindowBlurChanged: (listener: (blurred: boolean) => void) =>
    subscribe<boolean>('window:blur-changed', listener),
  onMenuCommand: (listener: (command: 'search' | 'settings' | 'paste-plain') => void) =>
    subscribe<'search' | 'settings' | 'paste-plain'>('menu:command', listener),
});
