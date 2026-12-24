import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron';
import { isMacPlatform } from '../../shared/platform.js';
import { tMain } from '../i18n/index.js';

export interface ContextMenuActions {
  onPastePlain: () => void;
  onReplaceMisspelling: (suggestion: string) => void;
  onOpenLink: (url: string) => void;
  onCopyLink: (url: string) => void;
}

const SAFE_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function getSafeExternalLink(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function buildContextMenuTemplate(
  params: Pick<
    ContextMenuParams,
    | 'isEditable'
    | 'selectionText'
    | 'linkURL'
    | 'misspelledWord'
    | 'dictionarySuggestions'
    | 'editFlags'
  >,
  actions: ContextMenuActions,
  options?: { locked?: boolean; platform?: NodeJS.Platform },
): MenuItemConstructorOptions[] {
  const locked = Boolean(options?.locked);
  if (locked && !params.isEditable) {
    return [];
  }

  const platform = options?.platform ?? process.platform;
  const copyLabel = isMacPlatform(platform) ? tMain('menu.copy') : tMain('contextMenu.copy');
  const items: MenuItemConstructorOptions[] = [];

  if (params.isEditable && params.misspelledWord && params.dictionarySuggestions.length > 0) {
    for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
      items.push({
        label: suggestion,
        click: () => actions.onReplaceMisspelling(suggestion),
      });
    }
    items.push({ type: 'separator' });
  }

  const safeLink = !locked ? getSafeExternalLink(params.linkURL || '') : null;
  if (safeLink) {
    items.push(
      {
        label: tMain('contextMenu.openLink'),
        click: () => actions.onOpenLink(safeLink),
      },
      {
        label: tMain('contextMenu.copyLink'),
        click: () => actions.onCopyLink(safeLink),
      },
    );
  }

  if (params.isEditable) {
    if (items.length > 0 && items[items.length - 1]?.type !== 'separator') {
      items.push({ type: 'separator' });
    }
    items.push(
      { role: 'undo', label: tMain('menu.undo'), enabled: params.editFlags.canUndo },
      { role: 'redo', label: tMain('menu.redo'), enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', label: tMain('menu.cut'), enabled: params.editFlags.canCut },
      { role: 'copy', label: copyLabel, enabled: params.editFlags.canCopy },
      { role: 'paste', label: tMain('menu.paste'), enabled: params.editFlags.canPaste },
      {
        label: tMain('menu.pasteAndMatchStyle'),
        enabled: params.editFlags.canPaste,
        click: () => actions.onPastePlain(),
      },
      { role: 'delete', label: tMain('menu.delete'), enabled: params.editFlags.canDelete },
      { type: 'separator' },
      { role: 'selectAll', label: tMain('menu.selectAll'), enabled: params.editFlags.canSelectAll },
    );
  } else if ((params.selectionText || '').trim().length > 0) {
    if (items.length > 0 && items[items.length - 1]?.type !== 'separator') {
      items.push({ type: 'separator' });
    }
    items.push(
      { role: 'copy', label: copyLabel, enabled: params.editFlags.canCopy },
      { role: 'selectAll', label: tMain('menu.selectAll'), enabled: params.editFlags.canSelectAll },
    );
  }

  return items;
}
