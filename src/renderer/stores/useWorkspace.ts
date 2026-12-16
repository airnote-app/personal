import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GEM_COLORS,
  type NotebookItem,
  type PageDetail,
  type PageSummary,
  type SectionItem,
} from '@shared/types';
import { notesApi } from '@client/api/client';
import i18n from '@renderer/i18n';
import { getErrorMessage } from '@renderer/i18n/errors';
import { createDraftDrainController } from '@renderer/utils/asyncGuards';
export { formatRelativeTime } from '@renderer/i18n/format';

export type SyncStatus = 'synced' | 'dirty' | 'saving' | 'error';

function buildContentJsonFromText(text: string): string {
  if (!text) return '{"type":"doc","content":[]}';
  const paragraphs = text.split('\n').map((line) =>
    line
      ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
      : { type: 'paragraph' },
  );
  return JSON.stringify({ type: 'doc', content: paragraphs });
}

interface PendingDraft {
  pageId: string;
  title: string;
  contentJson: string;
  contentText: string;
}

export function useWorkspace(enabled: boolean, onToast: (msg: string) => void) {
  const [loading, setLoading] = useState(true);
  const [notebooks, setNotebooks] = useState<NotebookItem[]>([]);
  const [allSections, setAllSections] = useState<SectionItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [pinnedPages, setPinnedPages] = useState<PageSummary[]>([]);
  const [trashPages, setTrashPages] = useState<PageSummary[]>([]);

  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<PageDetail | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');

  const drainRef = useRef(createDraftDrainController<PendingDraft>());
  const saveTimerRef = useRef<number | null>(null);
  const pageLoadSeqRef = useRef(0);
  const sectionLoadSeqRef = useRef(0);
  const notebookLoadSeqRef = useRef(0);
  const draftVersionRef = useRef(0);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  const reportError = useCallback(
    (err: unknown, fallbackKey: string) => {
      onToast(getErrorMessage(err, fallbackKey));
    },
    [onToast],
  );

  const discardPendingDraft = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    drainRef.current.clear();
    setSyncStatus('synced');
  }, []);

  const flushPendingSave = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const ok = await drainRef.current.flush(async (draft) => {
      setSyncStatus('saving');
      try {
        const { page } = await notesApi.updatePage(draft.pageId, {
          title: draft.title,
          contentText: draft.contentText,
          contentJson: draft.contentJson,
        });
        setPages((prev) =>
          prev.map((p) =>
            p.id === page.id
              ? { ...p, title: page.title, preview: page.preview, updatedAt: page.updatedAt }
              : p,
          ),
        );
        setPinnedPages((prev) =>
          prev.map((p) =>
            p.id === page.id
              ? { ...p, title: page.title, preview: page.preview, updatedAt: page.updatedAt }
              : p,
          ),
        );
        setActivePage((prev) =>
          prev && prev.id === page.id ? { ...prev, updatedAt: page.updatedAt } : prev,
        );
        return true;
      } catch {
        setSyncStatus('error');
        return false;
      }
    });

    if (ok && !drainRef.current.hasPending()) {
      setSyncStatus('synced');
    }
    return ok;
  }, []);

  const ensureSavedBeforeAction = useCallback(async (): Promise<boolean> => {
    const saved = await flushPendingSave();
    if (!saved) {
      onToast(i18n.t('workspace:toast.saveFailedStayOnPage'));
      return false;
    }
    return true;
  }, [flushPendingSave, onToast]);

  const refreshGlobalMeta = useCallback(async () => {
    const [nbRes, allSecRes, pinRes, trashRes] = await Promise.all([
      notesApi.listNotebooks(),
      notesApi.listAllSections(),
      notesApi.listPinnedPages(),
      notesApi.listTrashPages(),
    ]);
    setNotebooks(nbRes.notebooks);
    setAllSections(allSecRes.sections);
    setPinnedPages(pinRes.pages);
    setTrashPages(trashRes.pages);
    return {
      notebooks: nbRes.notebooks,
      allSections: allSecRes.sections,
      pinnedPages: pinRes.pages,
      trashPages: trashRes.pages,
    };
  }, []);

  const loadPageDetail = useCallback(
    async (pageId: string | null, options?: { force?: boolean }) => {
      if (
        !options?.force &&
        pageId !== null &&
        activePageRef.current?.id === pageId
      ) {
        return activePageRef.current;
      }
      if (!(await ensureSavedBeforeAction())) return null;
      const loadSeq = ++pageLoadSeqRef.current;
      const startDraftVersion = draftVersionRef.current;
      setActivePageId(pageId);
      if (!pageId) {
        setActivePage(null);
        setSyncStatus('synced');
        return null;
      }
      try {
        const { page } = await notesApi.getPage(pageId);
        if (pageLoadSeqRef.current !== loadSeq) {
          return null;
        }
        // Guard against a same-page reload response arriving after newer local edits
        if (
          activePageRef.current?.id === page.id &&
          draftVersionRef.current !== startDraftVersion
        ) {
          return activePageRef.current;
        }
        // If user edited the previous page while this page was loading, flush before swapping
        if (drainRef.current.hasPendingForOtherPage(page.id)) {
          const preSwapOk = await ensureSavedBeforeAction();
          if (!preSwapOk || pageLoadSeqRef.current !== loadSeq) {
            setActivePageId(activePageRef.current?.id ?? null);
            return null;
          }
        }
        setActivePage(page);
        if (!drainRef.current.hasPending()) {
          setSyncStatus('synced');
        }
        return page;
      } catch (err) {
        if (pageLoadSeqRef.current !== loadSeq) {
          return null;
        }
        reportError(err, 'workspace:errors.loadPage');
        return null;
      }
    },
    [ensureSavedBeforeAction, reportError],
  );

  const loadSectionPages = useCallback(
    async (sectionId: string | null, preferredPageId?: string | null) => {
      if (!(await ensureSavedBeforeAction())) return [];
      const secSeq = ++sectionLoadSeqRef.current;
      setActiveSectionId(sectionId);
      if (!sectionId) {
        setPages([]);
        setActivePageId(null);
        setActivePage(null);
        return [];
      }
      const { pages: nextPages } = await notesApi.listPages(sectionId);
      if (sectionLoadSeqRef.current !== secSeq) {
        return [];
      }
      setPages(nextPages);
      const targetId =
        preferredPageId !== undefined
          ? preferredPageId
          : (nextPages[0]?.id ?? null);
      if (targetId && nextPages.some((p) => p.id === targetId)) {
        await loadPageDetail(targetId);
      } else {
        if (drainRef.current.hasPending()) {
          const preSwapOk = await ensureSavedBeforeAction();
          if (!preSwapOk || sectionLoadSeqRef.current !== secSeq) {
            return nextPages;
          }
        }
        setActivePageId(null);
        setActivePage(null);
      }
      return nextPages;
    },
    [ensureSavedBeforeAction, loadPageDetail],
  );

  const selectNotebook = useCallback(
    async (notebookId: string | null, preferredSectionId?: string | null, preferredPageId?: string | null) => {
      if (!(await ensureSavedBeforeAction())) return;
      const nbSeq = ++notebookLoadSeqRef.current;
      setActiveNotebookId(notebookId);
      if (!notebookId) {
        setSections([]);
        setPages([]);
        setActiveSectionId(null);
        setActivePageId(null);
        setActivePage(null);
        return;
      }
      const { sections: nextSecs } = await notesApi.listSections(notebookId);
      if (notebookLoadSeqRef.current !== nbSeq) {
        return;
      }
      setSections(nextSecs);
      const targetSecId =
        preferredSectionId && nextSecs.some((s) => s.id === preferredSectionId)
          ? preferredSectionId
          : (nextSecs[0]?.id ?? null);
      await loadSectionPages(targetSecId, preferredPageId);
    },
    [ensureSavedBeforeAction, loadSectionPages],
  );

  // Initial load on authentication
  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    refreshGlobalMeta()
      .then(async ({ notebooks: nbs }) => {
        if (cancelled) return;
        if (nbs.length > 0) {
          await selectNotebook(nbs[0].id);
        } else {
          setSections([]);
          setPages([]);
          setActiveNotebookId(null);
          setActiveSectionId(null);
          setActivePageId(null);
          setActivePage(null);
        }
      })
      .catch((err) => {
        if (!cancelled) reportError(err, 'workspace:errors.loadWorkspace');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, refreshGlobalMeta, selectNotebook, reportError]);

  // Flush pending draft on unload
  useEffect(() => {
    const onBeforeUnload = () => {
      if (drainRef.current.hasPending()) {
        void flushPendingSave();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [flushPendingSave]);

  const updateActivePageDraft = useCallback(
    (patch: { title?: string; contentJson?: string; contentText?: string }) => {
      draftVersionRef.current += 1;
      setActivePage((prev) => {
        if (!prev) return prev;
        const nextTitle = patch.title ?? prev.title;
        const nextText = patch.contentText ?? prev.contentText;
        const nextJson =
          patch.contentJson ??
          (patch.contentText !== undefined
            ? buildContentJsonFromText(patch.contentText)
            : prev.contentJson);
        const preview = nextText.replace(/\s+/g, ' ').trim().slice(0, 120);

        drainRef.current.enqueue({
          pageId: prev.id,
          title: nextTitle,
          contentJson: nextJson,
          contentText: nextText,
        });
        setSyncStatus('dirty');

        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = window.setTimeout(() => {
          void flushPendingSave();
        }, 520);

        setPages((list) =>
          list.map((p) => (p.id === prev.id ? { ...p, title: nextTitle, preview } : p)),
        );
        setPinnedPages((list) =>
          list.map((p) => (p.id === prev.id ? { ...p, title: nextTitle, preview } : p)),
        );

        return {
          ...prev,
          title: nextTitle,
          contentJson: nextJson,
          contentText: nextText,
          preview,
        };
      });
    },
    [flushPendingSave],
  );

  // ==================== CRUD Actions ====================

  const createNotebook = useCallback(
    async (input?: { name?: string; icon?: string; color?: string }) => {
      try {
        const defaultName =
          input?.name?.trim() ||
          i18n.t('workspace:notebook.newDefaultName', { index: notebooks.length + 1 });
        const color = input?.color || GEM_COLORS[notebooks.length % GEM_COLORS.length];
        const icon = input?.icon || '📓';
        const res = await notesApi.createNotebook({
          name: defaultName,
          icon,
          color,
          createDefaultSection: true,
          defaultSectionName: i18n.t('workspace:section.defaultName'),
        });
        await refreshGlobalMeta();
        await selectNotebook(res.notebook.id, res.defaultSection?.id ?? null, null);
        onToast(i18n.t('workspace:toast.notebookCreated', { name: res.notebook.name }));
        return res;
      } catch (err) {
        reportError(err, 'workspace:errors.createNotebook');
        return null;
      }
    },
    [notebooks.length, refreshGlobalMeta, selectNotebook, onToast, reportError],
  );

  const updateNotebook = useCallback(
    async (id: string, patch: { name?: string; icon?: string; color?: string }) => {
      try {
        const { notebook } = await notesApi.updateNotebook(id, patch);
        await refreshGlobalMeta();
        onToast(i18n.t('workspace:toast.notebookUpdated', { name: notebook.name }));
        return notebook;
      } catch (err) {
        reportError(err, 'workspace:errors.updateNotebook');
        return null;
      }
    },
    [refreshGlobalMeta, onToast, reportError],
  );

  const deleteNotebook = useCallback(
    async (id: string) => {
      try {
        if (!(await ensureSavedBeforeAction())) return false;
        await notesApi.deleteNotebook(id);
        const { notebooks: nextNbs } = await refreshGlobalMeta();
        if (activeNotebookId === id) {
          await selectNotebook(nextNbs[0]?.id ?? null);
        }
        onToast(i18n.t('workspace:toast.notebookDeleted'));
        return true;
      } catch (err) {
        reportError(err, 'workspace:errors.deleteNotebook');
        return false;
      }
    },
    [activeNotebookId, ensureSavedBeforeAction, refreshGlobalMeta, selectNotebook, onToast, reportError],
  );

  const createSection = useCallback(
    async (notebookId: string, input?: { name?: string; color?: string }) => {
      try {
        const nbSections = allSections.filter((s) => s.notebookId === notebookId);
        const name =
          input?.name?.trim() ||
          i18n.t('workspace:section.newDefaultName', { index: nbSections.length + 1 });
        const color = input?.color || GEM_COLORS[nbSections.length % GEM_COLORS.length];
        const { section } = await notesApi.createSection(notebookId, { name, color });
        await refreshGlobalMeta();
        if (activeNotebookId === notebookId) {
          const { sections: nextSecs } = await notesApi.listSections(notebookId);
          setSections(nextSecs);
          await loadSectionPages(section.id, null);
        }
        onToast(i18n.t('workspace:toast.sectionCreated', { name: section.name }));
        return section;
      } catch (err) {
        reportError(err, 'workspace:errors.createSection');
        return null;
      }
    },
    [allSections, activeNotebookId, refreshGlobalMeta, loadSectionPages, onToast, reportError],
  );

  const updateSection = useCallback(
    async (id: string, patch: { name?: string; color?: string }) => {
      try {
        const { section } = await notesApi.updateSection(id, patch);
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
        }
        setActivePage((prev) =>
          prev && prev.sectionId === id
            ? { ...prev, sectionName: section.name, sectionColor: section.color }
            : prev,
        );
        onToast(i18n.t('workspace:toast.sectionUpdated', { name: section.name }));
        return section;
      } catch (err) {
        reportError(err, 'workspace:errors.updateSection');
        return null;
      }
    },
    [activeNotebookId, refreshGlobalMeta, onToast, reportError],
  );

  const deleteSection = useCallback(
    async (id: string) => {
      try {
        if (!(await ensureSavedBeforeAction())) return false;
        await notesApi.deleteSection(id);
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
          if (activeSectionId === id) {
            await loadSectionPages(nextSecs[0]?.id ?? null);
          }
        }
        onToast(i18n.t('workspace:toast.sectionDeleted'));
        return true;
      } catch (err) {
        reportError(err, 'workspace:errors.deleteSection');
        return false;
      }
    },
    [activeNotebookId, activeSectionId, ensureSavedBeforeAction, refreshGlobalMeta, loadSectionPages, onToast, reportError],
  );

  const reorderSections = useCallback(
    async (notebookId: string, orderedIds: string[]) => {
      // Optimistic local update for snappy drag-and-drop
      setSections((prev) => {
        const byId = new Map(prev.map((s) => [s.id, s]));
        const next: SectionItem[] = [];
        for (const id of orderedIds) {
          const item = byId.get(id);
          if (item) next.push(item);
        }
        for (const s of prev) {
          if (!orderedIds.includes(s.id)) next.push(s);
        }
        return next;
      });
      try {
        const res = await notesApi.reorderSections(notebookId, orderedIds);
        setSections(res.sections);
        await refreshGlobalMeta();
      } catch (err) {
        reportError(err, 'workspace:errors.reorderSections');
        const { sections: fresh } = await notesApi.listSections(notebookId).catch(() => ({ sections: [] }));
        if (fresh.length > 0) setSections(fresh);
      }
    },
    [refreshGlobalMeta, reportError],
  );

  const createPage = useCallback(
    async (sectionId: string, parentPageId: string | null = null) => {
      try {
        if (!(await ensureSavedBeforeAction())) return null;
        // Strictly empty title & empty body — placeholders render via input/textarea placeholder
        const { page } = await notesApi.createPage(sectionId, {
          title: '',
          parentPageId,
        });
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
        }
        const { pages: nextPages } = await notesApi.listPages(sectionId);
        setActiveSectionId(sectionId);
        setPages(nextPages);
        if (drainRef.current.hasPendingForOtherPage(page.id)) {
          const preSwapOk = await ensureSavedBeforeAction();
          if (!preSwapOk) {
            onToast(i18n.t('workspace:toast.pageCreatedStayOnCurrent'));
            return page;
          }
        }
        setActivePageId(page.id);
        setActivePage(page);
        if (!drainRef.current.hasPending()) {
          setSyncStatus('synced');
        }
        onToast(
          parentPageId ? i18n.t('workspace:toast.subpageCreated') : i18n.t('workspace:toast.pageCreated'),
        );
        return page;
      } catch (err) {
        reportError(err, 'workspace:errors.createPage');
        return null;
      }
    },
    [activeNotebookId, ensureSavedBeforeAction, refreshGlobalMeta, onToast, reportError],
  );

  const togglePinPage = useCallback(
    async (pageId: string, nextPinned: boolean) => {
      try {
        const { page } = await notesApi.updatePage(pageId, { isPinned: nextPinned });
        setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, isPinned: page.isPinned } : p)));
        setActivePage((prev) => (prev && prev.id === pageId ? { ...prev, isPinned: page.isPinned } : prev));
        const { pages: nextPinnedList } = await notesApi.listPinnedPages();
        setPinnedPages(nextPinnedList);
        onToast(page.isPinned ? i18n.t('workspace:toast.pinned') : i18n.t('workspace:toast.unpinned'));
        return page;
      } catch (err) {
        reportError(err, 'workspace:errors.togglePin');
        return null;
      }
    },
    [onToast, reportError],
  );

  const movePageToSection = useCallback(
    async (pageId: string, targetSectionId: string) => {
      try {
        if (!(await ensureSavedBeforeAction())) return null;
        const { page } = await notesApi.updatePage(pageId, { sectionId: targetSectionId });
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
        }
        if (activeSectionId) {
          const { pages: nextPages } = await notesApi.listPages(activeSectionId);
          setPages(nextPages);
          if (activePageId === pageId && activeSectionId !== targetSectionId) {
            await loadPageDetail(nextPages[0]?.id ?? null);
          }
        }
        onToast(
          i18n.t('workspace:toast.pageMoved', {
            sectionName: page.sectionName || i18n.t('workspace:section.targetFallback'),
          }),
        );
        return page;
      } catch (err) {
        reportError(err, 'workspace:errors.movePage');
        return null;
      }
    },
    [activeNotebookId, activeSectionId, activePageId, ensureSavedBeforeAction, refreshGlobalMeta, loadPageDetail, onToast, reportError],
  );

  const softDeletePage = useCallback(
    async (pageId: string) => {
      try {
        if (!(await ensureSavedBeforeAction())) return false;
        await notesApi.deletePage(pageId, false);
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
        }
        if (activeSectionId) {
          const { pages: nextPages } = await notesApi.listPages(activeSectionId);
          setPages(nextPages);
          if (activePageId === pageId) {
            await loadPageDetail(nextPages[0]?.id ?? null);
          }
        } else if (activePageId === pageId) {
          setActivePageId(null);
          setActivePage(null);
        }
        onToast(i18n.t('workspace:toast.movedToTrash'));
        return true;
      } catch (err) {
        reportError(err, 'workspace:errors.deletePage');
        return false;
      }
    },
    [activeNotebookId, activeSectionId, activePageId, ensureSavedBeforeAction, refreshGlobalMeta, loadPageDetail, onToast, reportError],
  );

  const restorePage = useCallback(
    async (pageId: string) => {
      try {
        const { page } = await notesApi.updatePage(pageId, { isDeleted: false });
        await refreshGlobalMeta();
        if (activeNotebookId) {
          const { sections: nextSecs } = await notesApi.listSections(activeNotebookId);
          setSections(nextSecs);
        }
        if (activeSectionId === page.sectionId) {
          const { pages: nextPages } = await notesApi.listPages(activeSectionId);
          setPages(nextPages);
        }
        onToast(
          i18n.t('workspace:toast.pageRestored', {
            title: page.title || i18n.t('workspace:page.untitled'),
          }),
        );
        return page;
      } catch (err) {
        reportError(err, 'workspace:errors.restorePage');
        return null;
      }
    },
    [activeNotebookId, activeSectionId, refreshGlobalMeta, onToast, reportError],
  );

  const permanentDeletePage = useCallback(
    async (pageId: string) => {
      try {
        await notesApi.deletePage(pageId, true);
        await refreshGlobalMeta();
        onToast(i18n.t('workspace:toast.pageDeletedPermanently'));
        return true;
      } catch (err) {
        reportError(err, 'workspace:errors.permanentDeletePage');
        return false;
      }
    },
    [refreshGlobalMeta, onToast, reportError],
  );

  const emptyTrash = useCallback(async () => {
    try {
      const res = await notesApi.emptyTrash();
      await refreshGlobalMeta();
      onToast(i18n.t('workspace:toast.trashEmptied', { count: res.deletedCount }));
      return true;
    } catch (err) {
      reportError(err, 'workspace:errors.emptyTrash');
      return false;
    }
  }, [refreshGlobalMeta, onToast, reportError]);

  const reorderPages = useCallback(
    async (sectionId: string, orderedIds: string[]) => {
      // Optimistic local update for snappy drag-and-drop
      setPages((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        const next: PageSummary[] = [];
        for (const id of orderedIds) {
          const item = byId.get(id);
          if (item) next.push(item);
        }
        for (const p of prev) {
          if (!orderedIds.includes(p.id)) next.push(p);
        }
        return next;
      });
      try {
        const res = await notesApi.reorderPages(sectionId, orderedIds);
        setPages(res.pages);
      } catch (err) {
        reportError(err, 'workspace:errors.reorderPages');
        const { pages: fresh } = await notesApi.listPages(sectionId).catch(() => ({ pages: [] }));
        setPages(fresh);
      }
    },
    [reportError],
  );

  const reloadAll = useCallback(async () => {
    try {
      const { notebooks: nbs } = await refreshGlobalMeta();
      const targetNbId =
        activeNotebookId && nbs.some((n) => n.id === activeNotebookId)
          ? activeNotebookId
          : (nbs[0]?.id ?? null);
      activePageRef.current = null;
      await selectNotebook(targetNbId);
    } catch (err) {
      reportError(err, 'workspace:errors.refreshWorkspace');
    }
  }, [activeNotebookId, refreshGlobalMeta, selectNotebook, reportError]);

  const jumpToPage = useCallback(
    async (notebookId: string, sectionId: string, pageId: string) => {
      if (!(await ensureSavedBeforeAction())) return;
      if (notebookId !== activeNotebookId) {
        await selectNotebook(notebookId, sectionId, pageId);
      } else if (sectionId !== activeSectionId) {
        await loadSectionPages(sectionId, pageId);
      } else {
        await loadPageDetail(pageId);
      }
    },
    [activeNotebookId, activeSectionId, ensureSavedBeforeAction, selectNotebook, loadSectionPages, loadPageDetail],
  );

  const activeNotebook = notebooks.find((n) => n.id === activeNotebookId) ?? null;
  const activeSection = sections.find((s) => s.id === activeSectionId) ?? null;

  return {
    loading,
    notebooks,
    allSections,
    sections,
    pages,
    pinnedPages,
    trashPages,
    activeNotebookId,
    activeSectionId,
    activePageId,
    activeNotebook,
    activeSection,
    activePage,
    syncStatus,
    selectNotebook,
    loadSectionPages,
    loadPageDetail,
    jumpToPage,
    updateActivePageDraft,
    discardPendingDraft,
    flushPendingSave,
    createNotebook,
    updateNotebook,
    deleteNotebook,
    createSection,
    updateSection,
    deleteSection,
    reorderSections,
    createPage,
    togglePinPage,
    movePageToSection,
    softDeletePage,
    restorePage,
    permanentDeletePage,
    emptyTrash,
    reorderPages,
    reloadAll,
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspace>;
