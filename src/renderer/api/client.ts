import type {
  AttachmentItem,
  BackupStorageInfo,
  ClearAllLocalDataResult,
  DesktopAppInfo,
  DesktopPreferences,
  ImportArchiveResult,
  NotebookItem,
  PageDetail,
  PageSummary,
  PrivacyLockStatus,
  SearchResultItem,
  SectionItem,
  SnapshotItem,
} from '@shared/types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type IpcEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { status: number; code: string; message: string; details?: unknown } };

async function ipcCall<T>(channel: string, ...args: unknown[]): Promise<T> {
  if (!window.airnote?.invoke) {
    throw new ApiError(500, 'BRIDGE_MISSING', 'Desktop runtime bridge is unavailable');
  }
  const envelope = (await window.airnote.invoke<IpcEnvelope<T>>(channel, ...args)) as IpcEnvelope<T>;
  if (!envelope || !envelope.ok) {
    const err = envelope && !envelope.ok ? envelope.error : undefined;
    throw new ApiError(
      err?.status ?? 500,
      err?.code ?? 'IPC_ERROR',
      err?.message ?? 'Local operation failed',
      err?.details,
    );
  }
  return envelope.data;
}

export const notesApi = {
  listNotebooks(): Promise<{ notebooks: NotebookItem[] }> {
    return ipcCall('notes:listNotebooks');
  },

  createNotebook(input: {
    name: string;
    icon?: string;
    color?: string;
    createDefaultSection?: boolean;
    defaultSectionName?: string;
  }): Promise<{ notebook: NotebookItem; defaultSection?: SectionItem }> {
    return ipcCall('notes:createNotebook', input);
  },

  updateNotebook(
    id: string,
    patch: { name?: string; icon?: string; color?: string; sortOrder?: number },
  ): Promise<{ notebook: NotebookItem }> {
    return ipcCall('notes:updateNotebook', id, patch);
  },

  reorderNotebooks(orderedIds: string[]): Promise<{ ok: true; notebooks: NotebookItem[] }> {
    return ipcCall('notes:reorderNotebooks', orderedIds);
  },

  deleteNotebook(id: string): Promise<{ ok: true }> {
    return ipcCall('notes:deleteNotebook', id);
  },

  listAllSections(): Promise<{ sections: SectionItem[] }> {
    return ipcCall('notes:listAllSections');
  },

  listSections(notebookId: string): Promise<{ sections: SectionItem[] }> {
    return ipcCall('notes:listSections', notebookId);
  },

  createSection(
    notebookId: string,
    input: { name: string; color?: string },
  ): Promise<{ section: SectionItem }> {
    return ipcCall('notes:createSection', notebookId, input);
  },

  updateSection(
    id: string,
    patch: { name?: string; color?: string; sortOrder?: number; notebookId?: string },
  ): Promise<{ section: SectionItem }> {
    return ipcCall('notes:updateSection', id, patch);
  },

  reorderSections(notebookId: string, orderedIds: string[]): Promise<{ ok: true; sections: SectionItem[] }> {
    return ipcCall('notes:reorderSections', notebookId, orderedIds);
  },

  deleteSection(id: string): Promise<{ ok: true }> {
    return ipcCall('notes:deleteSection', id);
  },

  listPages(sectionId: string): Promise<{ pages: PageSummary[] }> {
    return ipcCall('notes:listPages', sectionId);
  },

  createPage(
    sectionId: string,
    input: { title?: string; parentPageId?: string | null } = {},
  ): Promise<{ page: PageDetail }> {
    return ipcCall('notes:createPage', sectionId, input);
  },

  reorderPages(sectionId: string, orderedIds: string[]): Promise<{ ok: true; pages: PageSummary[] }> {
    return ipcCall('notes:reorderPages', sectionId, orderedIds);
  },

  getPage(pageId: string): Promise<{ page: PageDetail }> {
    return ipcCall('notes:getPage', pageId);
  },

  updatePage(
    pageId: string,
    patch: {
      title?: string;
      contentJson?: string;
      contentText?: string;
      isPinned?: boolean;
      isDeleted?: boolean;
      sectionId?: string;
      parentPageId?: string | null;
      sortOrder?: number;
    },
  ): Promise<{ page: PageDetail }> {
    return ipcCall('notes:updatePage', pageId, patch);
  },

  deletePage(pageId: string, permanent = false): Promise<{ ok: true; permanent: boolean }> {
    return ipcCall('notes:deletePage', pageId, permanent);
  },

  listPinnedPages(): Promise<{ pages: PageSummary[] }> {
    return ipcCall('notes:listPinnedPages');
  },

  listTrashPages(): Promise<{ pages: PageSummary[] }> {
    return ipcCall('notes:listTrashPages');
  },

  emptyTrash(): Promise<{ ok: true; deletedCount: number }> {
    return ipcCall('notes:emptyTrash');
  },

  quickSearch(q: string): Promise<{ pages: PageSummary[] }> {
    return ipcCall('notes:quickSearch', q);
  },
};

export const searchApi = {
  search(q: string, limit = 30): Promise<{ results: SearchResultItem[] }> {
    return ipcCall('search:query', q, limit);
  },
};

export const attachmentsApi = {
  list(pageId: string): Promise<{ attachments: AttachmentItem[] }> {
    return ipcCall('attachments:list', pageId);
  },

  async upload(pageId: string, file: File): Promise<{ attachment: AttachmentItem }> {
    const buffer = await file.arrayBuffer();
    return ipcCall('attachments:upload', pageId, {
      filename: file.name || (file.type?.startsWith('image/') ? 'image.png' : 'attachment'),
      mimeType: file.type || 'application/octet-stream',
      bytes: new Uint8Array(buffer),
    });
  },

  remove(attachmentId: string): Promise<{ ok: true }> {
    return ipcCall('attachments:remove', attachmentId);
  },

  saveAs(attachmentId: string): Promise<{ saved: boolean; filePath?: string }> {
    return ipcCall('attachments:saveAs', attachmentId);
  },
};

export const privacyApi = {
  getStatus(): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:getStatus');
  },
  enableLock(password: string, touchIdEnabled?: boolean): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:enableLock', password, touchIdEnabled);
  },
  changePassword(currentPassword: string, newPassword: string): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:changePassword', currentPassword, newPassword);
  },
  disableLock(currentPassword: string): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:disableLock', currentPassword);
  },
  lockNow(): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:lockNow');
  },
  unlockWithPassword(password: string): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:unlockWithPassword', password);
  },
  unlockWithTouchId(): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:unlockWithTouchId');
  },
  resetPasswordWithSystemAuth(newPassword: string): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:resetPasswordWithSystemAuth', newPassword);
  },
  disableLockWithSystemAuth(): Promise<PrivacyLockStatus> {
    return ipcCall('privacy:disableLockWithSystemAuth');
  },
};

export const backupApi = {
  getInfo(): Promise<BackupStorageInfo> {
    return ipcCall('backup:getInfo');
  },
  createSnapshot(): Promise<{ snapshot: SnapshotItem }> {
    return ipcCall('backup:createSnapshot');
  },
  exportArchive(password?: string): Promise<{ exported: boolean; filePath?: string; sizeBytes?: number }> {
    return ipcCall('backup:exportArchive', password);
  },
  pickArchiveFile(): Promise<{
    selected: boolean;
    filePath?: string;
    filename?: string;
    passwordProtected?: boolean;
  }> {
    return ipcCall('backup:pickArchiveFile');
  },
  importArchive(
    filePath: string,
    mode: 'merge' | 'overwrite',
    password?: string,
  ): Promise<ImportArchiveResult> {
    return ipcCall('backup:importArchive', filePath, mode, password);
  },
  openDataDir(): Promise<{ ok: true }> {
    return ipcCall('backup:openDataDir');
  },
  clearAllData(confirmPhrase: string, lockPassword?: string): Promise<ClearAllLocalDataResult> {
    return ipcCall('backup:clearAllData', confirmPhrase, lockPassword);
  },
  exportMarkdown(defaultFilename: string, markdownContent: string): Promise<{ exported: boolean; filePath?: string }> {
    return ipcCall('backup:exportMarkdown', defaultFilename, markdownContent);
  },
  exportPdf(defaultFilename: string): Promise<{ exported: boolean; filePath?: string }> {
    return ipcCall('backup:exportPdf', defaultFilename);
  },
};

export const systemApi = {
  getAppInfo(): Promise<DesktopAppInfo> {
    return ipcCall('system:getAppInfo');
  },
  getPreferences(): Promise<DesktopPreferences> {
    return ipcCall('system:getPreferences');
  },
  updatePreferences(patch: Partial<DesktopPreferences>): Promise<DesktopPreferences> {
    return ipcCall('system:updatePreferences', patch);
  },
  openExternal(url: string): Promise<{ ok: true }> {
    return ipcCall('system:openExternal', url);
  },
  relaunch(): Promise<{ ok: true }> {
    return ipcCall('system:relaunch');
  },
};
