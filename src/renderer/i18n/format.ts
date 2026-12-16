import i18n, { getActiveLocale } from './index';

function resolveLocaleTag(locale?: string): string {
  const active = locale || getActiveLocale();
  return active === 'en' ? 'en-US' : 'zh-CN';
}

export function formatRelativeTime(ts: number, locale?: string): string {
  const active = locale || getActiveLocale();
  const tag = resolveLocaleTag(active);
  const diff = Date.now() - ts;
  if (diff < 60_000) {
    return String(i18n.t('common:time.justNow', locale ? { lng: locale } : {}));
  }
  if (diff < 3600_000) {
    const minutes = Math.max(1, Math.floor(diff / 60_000));
    try {
      const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'always' });
      return rtf.format(-minutes, 'minute');
    } catch {
      return String(
        i18n.t('common:time.minutesAgo', { count: minutes, ...(locale ? { lng: locale } : {}) }),
      );
    }
  }
  const d = new Date(ts);
  const now = new Date();
  const hhmm = new Intl.DateTimeFormat(tag, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: active === 'en',
  }).format(d);

  if (d.toDateString() === now.toDateString()) {
    return String(
      i18n.t('common:time.today', { time: hhmm, ...(locale ? { lng: locale } : {}) }),
    );
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return String(
      i18n.t('common:time.yesterday', { time: hhmm, ...(locale ? { lng: locale } : {}) }),
    );
  }
  return new Intl.DateTimeFormat(tag, {
    month: active === 'en' ? 'short' : 'numeric',
    day: 'numeric',
  }).format(d);
}

export function formatDateTime(ts: number, locale?: string): string {
  const tag = resolveLocaleTag(locale);
  return new Intl.DateTimeFormat(tag, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ts));
}
