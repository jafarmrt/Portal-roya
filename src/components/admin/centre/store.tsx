import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { HR_EVENT, MEETINGS_EVENT, RECRUITMENT_EVENT, usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { setLeaveGuard } from '../../../lib/leaveGuard';
import { addUnsavedCheck } from '../../../lib/unsavedWork';
import { defaultSetting, sameSetting, settingField } from '../../../../shared/settingsCentre';
import { cleaned, problemWith } from './checks';

// What «مرکز تنظیمات» holds: the saved value of every setting this person may change, and the changes they
// made and have not saved. Changes gather while they move between the settings' pages, and one bar saves them.

export interface LaunchChoices {
  badge: boolean;
  card: boolean;
  draft: boolean;
}

interface Change {
  value: unknown;
  /** The saved value it was made from; the server refuses to write over one that changed meanwhile. */
  was: unknown;
}

interface SaveResult {
  saved: string[];
  failed: { keys: string[]; message: string }[];
  values: Record<string, unknown>;
}

interface Centre {
  has: (key: string) => boolean;
  /** The value as it stands on the page: the unsaved change, or what is saved. */
  value: <T>(key: string) => T;
  saved: <T>(key: string) => T;
  set: (key: string, value: unknown, announce?: LaunchChoices) => void;
  /** Drops the unsaved change of one setting. */
  revert: (key: string) => void;
  revertAll: () => void;
  changed: (key: string) => boolean;
  /** The keys with unsaved changes, in the order they were made. */
  changes: string[];
  defaultOf: (key: string) => unknown;
  /** Why a setting was not saved, or what is wrong with what is typed. */
  problem: (key: string) => string | undefined;
  impact: () => Promise<string[]>;
  save: () => Promise<boolean>;
  /** Takes the server's values, e.g. after an undo. */
  replace: (values: Record<string, unknown>) => void;
  reload: () => Promise<void>;
}

const Context = createContext<Centre | null>(null);

export const useCentre = () => {
  const centre = useContext(Context);
  if (!centre) throw new Error('useCentre is used outside the settings centre');
  return centre;
};

/** One setting as its editor uses it. */
export function useSetting<T>(key: string) {
  const centre = useCentre();
  return { value: centre.value<T>(key), set: (value: T) => centre.set(key, value), changed: centre.changed(key), problem: centre.problem(key) };
}

const LEAVE = 'تغییراتی که ذخیره نکرده‌اید از دست می‌رود. بدون ذخیره ادامه می‌دهید؟';

export const CentreProvider: React.FC<{ children: React.ReactNode; loading: React.ReactNode }> = ({ children, loading }) => {
  const { appSettings, roles, org } = usePortal();
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  const [defaults, setDefaults] = useState<Record<string, unknown>>({});
  const [draft, setDraft] = useState<Record<string, Change>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState<Record<string, LaunchChoices>>({});
  const [error, setError] = useState('');

  const replace = useCallback((next: Record<string, unknown>) => {
    setValues(next);
    // A change that is now what is saved is no change; one that is gone (a permission taken away) goes too.
    setDraft((d) => Object.fromEntries(Object.entries(d).filter(([key, c]) => key in next && !sameSetting(c.value, next[key]))));
  }, []);

  const reload = useCallback(async () => {
    try {
      const res = await api.get<{ values: Record<string, unknown>; defaults: Record<string, unknown> }>('/api/settings/centre');
      setDefaults(res.defaults);
      replace(res.values);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [replace]);

  // Read again when the portal hears that someone changed one of its parts.
  useEffect(() => void reload(), [reload, appSettings, roles, org.roles]);
  useEffect(() => {
    const again = () => void reload();
    const events = [HR_EVENT, RECRUITMENT_EVENT, MEETINGS_EVENT];
    for (const e of events) window.addEventListener(e, again);
    return () => {
      for (const e of events) window.removeEventListener(e, again);
    };
  }, [reload]);

  // Leaving the settings, closing the browser tab and the portal's own refresh all ask first.
  const dirty = useRef(false);
  dirty.current = Object.keys(draft).length > 0;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    const removers = [setLeaveGuard(() => !dirty.current || window.confirm(LEAVE)), addUnsavedCheck(() => dirty.current)];
    return () => {
      window.removeEventListener('beforeunload', warn);
      for (const remove of removers) remove();
    };
  }, []);

  const centre = useMemo<Centre | null>(() => {
    if (!values) return null;
    const body = () => ({ changes: Object.entries(draft).map(([key, c]) => ({ key, value: cleaned(key, c.value), was: c.was })), announce });
    const drop = (keys: string[]) => {
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !keys.includes(k))));
      setProblems((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !keys.includes(k))));
    };
    return {
      has: (key) => key in values,
      value: <T,>(key: string) => (key in draft ? draft[key].value : values[key]) as T,
      saved: <T,>(key: string) => values[key] as T,
      set: (key, value, choices) => {
        setProblems((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== key)));
        setDraft((d) => {
          const was = key in d ? d[key].was : values[key];
          const { [key]: _old, ...rest } = d;
          return sameSetting(cleaned(key, value), values[key]) && sameSetting(was, values[key]) ? rest : { ...d, [key]: { value, was } };
        });
        if (choices) setAnnounce((a) => ({ ...a, [key.slice(key.indexOf('.') + 1)]: choices }));
      },
      revert: (key) => drop([key]),
      revertAll: () => drop(Object.keys(draft)),
      changed: (key) => key in draft,
      changes: Object.keys(draft),
      defaultOf: (key) => defaults[key] ?? defaultSetting(key),
      problem: (key) => problems[key] ?? (key in draft ? problemWith(key, draft[key].value) : undefined),
      impact: async () => (await api.post<{ lines: string[] }>('/api/settings/centre/impact', body())).lines,
      save: async () => {
        try {
          const res = await api.put<SaveResult>('/api/settings/centre', body());
          drop(res.saved);
          setValues(res.values);
          setProblems(Object.fromEntries(res.failed.flatMap((f) => f.keys.map((k) => [k, f.message]))));
          // What was refused stays on the page, compared from now on with what the server has.
          setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k in res.values).map(([k, c]) => [k, { ...c, was: res.values[k] }])));
          if (res.failed.length === 0) toast.success('تغییرها ذخیره شد.');
          else toast.error(res.failed.map((f) => `${f.keys.map((k) => settingField(k)?.label ?? 'تنظیم').join('، ')}: ${f.message}`).join('\n'));
          return res.failed.length === 0;
        } catch (err) {
          toast.error(errorMessage(err));
          return false;
        }
      },
      replace,
      reload,
    };
  }, [values, defaults, draft, problems, announce, replace, reload]);

  if (error && !centre) return <p role="alert" className="text-sm text-danger-700 text-center py-10">{error}</p>;
  return centre ? <Context.Provider value={centre}>{children}</Context.Provider> : loading;
};
