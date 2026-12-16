import { ApiError } from '@renderer/api/client';
import i18n from './index';

interface StructuredErrorDetails {
  reason?: string;
  params?: Record<string, string | number>;
  issues?: Array<{
    path?: string;
    key?: string;
    params?: Record<string, string | number>;
  }>;
}

function asRecord(value: unknown): StructuredErrorDetails | null {
  if (!value || typeof value !== 'object') return null;
  return value as StructuredErrorDetails;
}

export function getErrorMessage(err: unknown, fallback?: string, lng?: string): string {
  const lngOpt = lng ? { lng } : {};

  if (err instanceof ApiError) {
    const details = asRecord(err.details);
    const params: Record<string, string | number> = { ...(details?.params ?? {}) };

    const firstIssue = details?.issues?.[0];
    if (firstIssue?.key) {
      const key = firstIssue.key.startsWith('validation.')
        ? `errors:${firstIssue.key}`
        : `errors:validation.${firstIssue.key}`;
      if (i18n.exists(key, lngOpt)) {
        return String(
          i18n.t(key as never, { ...params, ...(firstIssue.params ?? {}), ...lngOpt } as never),
        );
      }
    }

    if (err.code) {
      if (details?.reason) {
        const reasonKey = `errors:codes.${err.code}.${details.reason}`;
        if (i18n.exists(reasonKey, lngOpt)) {
          return String(i18n.t(reasonKey as never, { ...params, ...lngOpt } as never));
        }
      }

      const defaultReasonKey = `errors:codes.${err.code}.default`;
      if (i18n.exists(defaultReasonKey, lngOpt)) {
        return String(i18n.t(defaultReasonKey as never, { ...params, ...lngOpt } as never));
      }

      const codeKey = `errors:codes.${err.code}`;
      if (i18n.exists(codeKey, lngOpt)) {
        const val = i18n.t(codeKey as never, { ...params, ...lngOpt } as never);
        if (typeof val === 'string') {
          return val;
        }
      }
    }

    if (fallback) {
      if (i18n.exists(fallback, lngOpt)) {
        return String(i18n.t(fallback as never, lngOpt as never));
      }
      return fallback;
    }

    if (err.message) {
      return err.message;
    }
  }

  if (fallback) {
    if (i18n.exists(fallback, lngOpt)) {
      return String(i18n.t(fallback as never, lngOpt as never));
    }
    return fallback;
  }

  return String(i18n.t('errors:unknown' as never, lngOpt as never));
}
