import {
  CLEAR_ALL_DATA_CONFIRM_PHRASES,
  type DesktopLocalePreference,
  type Locale,
} from './locales.js';

export const LOCAL_USER_ID = 'local';
export const CLEAR_ALL_DATA_CONFIRM_PHRASE = CLEAR_ALL_DATA_CONFIRM_PHRASES['zh-CN'];

export const GEM_COLORS = [
  '#6366F1', // 星海靛
  '#06B6D4', // 冰川蓝
  '#EC4899', // 樱花晶
  '#10B981', // 薄荷翡
  '#F59E0B', // 琥珀蜜
  '#A855F7', // 紫晶
  '#F43F5E', // 珊瑚红
  '#3B82F6', // 晴空蓝
] as const;

export const NOTEBOOK_ICONS = [
  '💎',
  '✈️',
  '📓',
  '🌿',
  '🚀',
  '📚',
  '💡',
  '🏠',
  '🎨',
  '🔐',
] as const;

export type ThemePreference = 'light' | 'dark' | 'system';

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface NotebookItem {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  sectionCount: number;
  pageCount: number;
  sectionColors: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SectionItem {
  id: string;
  notebookId: string;
  name: string;
  color: string;
  sortOrder: number;
  pageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface PageSummary {
  id: string;
  sectionId: string;
  notebookId: string;
  parentPageId: string | null;
  title: string;
  preview: string;
  isPinned: boolean;
  isDeleted: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  sectionName?: string;
  sectionColor?: string;
  notebookName?: string;
  notebookIcon?: string;
}

export interface PageDetail extends PageSummary {
  contentJson: string;
  contentText: string;
  encryptionVer: number;
}

export interface AttachmentItem {
  id: string;
  pageId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt: number;
}

export interface SearchResultItem {
  id: string;
  notebookId: string;
  notebookName: string;
  notebookIcon: string;
  sectionId: string;
  sectionName: string;
  sectionColor: string;
  title: string;
  snippet: string;
  isPinned: boolean;
  updatedAt: number;
}

export interface DesktopPreferences {
  theme: ThemePreference;
  softGlow: boolean;
  locale: DesktopLocalePreference;
  trayEnabled: boolean;
  globalShortcutEnabled: boolean;
  globalShortcut: string;
  lockEnabled: boolean;
  touchIdEnabled: boolean;
  autoLockMinutes: number; // 0 = disabled
  lockOnSleep: boolean;
  blurOnUnfocus: boolean;
}

export interface PrivacyLockStatus {
  lockEnabled: boolean;
  locked: boolean;
  touchIdAvailable: boolean;
  touchIdEnabled: boolean;
  systemAuthAvailable: boolean;
  autoLockMinutes: number;
  lockOnSleep: boolean;
  blurOnUnfocus: boolean;
}

export interface SnapshotItem {
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

export interface BackupStorageInfo {
  dataDir: string;
  dbSizeBytes: number;
  uploadsSizeBytes: number;
  notebookCount: number;
  pageCount: number;
  trashPageCount: number;
  attachmentCount: number;
  snapshots: SnapshotItem[];
}

export interface ClearAllLocalDataResult {
  ok: true;
  preferences: DesktopPreferences;
  lockStatus: PrivacyLockStatus;
}

export interface ImportArchiveResult {
  ok: true;
  mode: 'merge' | 'overwrite';
  stats: {
    notebooks: number;
    sections: number;
    pages: number;
    attachments: number;
  };
}

export interface DesktopAppInfo {
  version: string;
  platform: NodeJS.Platform;
  electronVersion: string;
  nodeVersion: string;
  dataDir: string;
  resolvedTheme: 'light' | 'dark';
  resolvedLocale: Locale;
}
