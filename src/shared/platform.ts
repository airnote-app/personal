export function isMacPlatform(platform: string = detectRuntimePlatform()): boolean {
  return platform === 'darwin';
}

export function isWindowsPlatform(platform: string = detectRuntimePlatform()): boolean {
  return platform === 'win32';
}

interface RuntimeGlobals {
  airnote?: { platform?: NodeJS.Platform };
  navigator?: { platform?: string; userAgent?: string };
}

export function detectRuntimePlatform(): NodeJS.Platform {
  const g = globalThis as unknown as RuntimeGlobals;
  if (g.airnote?.platform) {
    return g.airnote.platform;
  }
  if (typeof process !== 'undefined' && typeof process.platform === 'string') {
    return process.platform;
  }
  if (g.navigator) {
    const raw = g.navigator.platform || g.navigator.userAgent || '';
    if (/Mac|iPhone|iPad|iPod/i.test(raw)) return 'darwin';
    if (/Win/i.test(raw)) return 'win32';
    if (/Linux/i.test(raw)) return 'linux';
  }
  return 'darwin';
}

export function getDefaultGlobalShortcut(platform: string = detectRuntimePlatform()): string {
  // Alt+Space opens the native window system menu on Windows, so use Alt+Shift+Space there.
  return isMacPlatform(platform) ? 'Alt+Space' : 'Alt+Shift+Space';
}

export interface PlatformShortcutLabels {
  search: string;
  settings: string;
  lock: string;
  globalToggle: string;
  globalToggleVerbose: string;
  undo: string;
  redo: string;
  bold: string;
  italic: string;
  underline: string;
  clearFormat: string;
}

export function getPlatformShortcutLabels(
  platform: string = detectRuntimePlatform(),
): PlatformShortcutLabels {
  if (isMacPlatform(platform)) {
    return {
      search: '⌘K',
      settings: '⌘,',
      lock: '⌘⇧L',
      globalToggle: '⌥ Space',
      globalToggleVerbose: 'Option + Space',
      undo: '⌘Z',
      redo: '⇧⌘Z',
      bold: '⌘B',
      italic: '⌘I',
      underline: '⌘U',
      clearFormat: '⌘\\',
    };
  }
  return {
    search: 'Ctrl+K',
    settings: 'Ctrl+,',
    lock: 'Ctrl+Shift+L',
    globalToggle: 'Alt+Shift+Space',
    globalToggleVerbose: 'Alt + Shift + Space',
    undo: 'Ctrl+Z',
    redo: 'Ctrl+Y',
    bold: 'Ctrl+B',
    italic: 'Ctrl+I',
    underline: 'Ctrl+U',
    clearFormat: 'Ctrl+\\',
  };
}

export function formatAcceleratorForDisplay(
  accelerator: string,
  platform: string = detectRuntimePlatform(),
): { short: string; verbose: string } {
  const trimmed = accelerator.trim();
  if (!trimmed) {
    const defaults = getPlatformShortcutLabels(platform);
    return { short: defaults.globalToggle, verbose: defaults.globalToggleVerbose };
  }
  if (isMacPlatform(platform)) {
    if (trimmed === 'Alt+Space') {
      return { short: '⌥ Space', verbose: 'Option + Space' };
    }
    const short = trimmed
      .replace(/CommandOrControl|CmdOrCtrl|Command|Cmd/gi, '⌘')
      .replace(/Control|Ctrl/gi, '⌃')
      .replace(/Shift/gi, '⇧')
      .replace(/Option|Alt/gi, '⌥')
      .replace(/\+/g, ' ');
    const verbose = trimmed
      .replace(/CommandOrControl|CmdOrCtrl/gi, 'Command')
      .replace(/Alt/gi, 'Option')
      .replace(/\+/g, ' + ');
    return { short, verbose };
  }
  const normalized = trimmed
    .replace(/CommandOrControl|CmdOrCtrl/gi, 'Ctrl')
    .replace(/Option/gi, 'Alt');
  return {
    short: normalized,
    verbose: normalized.replace(/\+/g, ' + '),
  };
}
