import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, UserCheck } from 'lucide-react';
import { type OpenWork, type OpenWorkItem, openWorkText, stallsWithout } from '../../../shared/openWork';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import type { UserProfile } from '../../types';
import { labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';

/** «Nobody», chosen outright; an empty choice is not one. */
const NOBODY = 'nobody';

/**
 * What a colleague holds and has open, and who takes it over. `value` is undefined until that is settled:
 * a successor's id, or null when nobody takes over (or there is nothing to take).
 */
export function useOpenWork(userId: string, wanted: boolean, onlyAccount = false) {
  const [work, setWork] = useState<OpenWork | null>(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState('');
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    setError('');
    api.get<OpenWork>(`/api/employees/${userId}/open-work${onlyAccount ? '?for=account' : ''}`).then(
      (w) => {
        if (!live) return;
        setWork(w);
        setChoice((c) => c || (w.suggestedId ?? ''));
      },
      (err) => live && setError(errorMessage(err)),
    );
    return () => {
      live = false;
    };
  }, [userId, wanted, onlyAccount]);
  const value = !work ? undefined : work.items.length === 0 || choice === NOBODY ? null : choice || undefined;
  return { work, error, choice, setChoice, value };
}
export type OpenWorkState = ReturnType<typeof useOpenWork>;

const ItemLine: React.FC<{ item: OpenWorkItem }> = ({ item }) => (
  <li className="flex items-start gap-2">
    <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${item.stalls ? 'bg-red-600' : 'bg-slate-400'}`} aria-hidden />
    <span>
      {item.label}
      {item.count > 1 && ` (${toPersianDigits(item.count)})`}
      {item.examples.length > 0 && <span className="text-muted">: {item.examples.join('، ')}{item.count > item.examples.length ? ' و …' : ''}</span>}
      {item.stalls && <strong className="text-red-700"> · بدون جانشین می‌ایستد</strong>}
      {!item.moves && <span className="text-muted"> · خودکار سپرده نمی‌شود</span>}
    </span>
  </li>
);

/** The list, and the choice of successor. */
export const OpenWorkPanel: React.FC<{ user: UserProfile; state: OpenWorkState; mayLeave?: boolean }> = ({ user, state, mayLeave = true }) => {
  const { employees, currentUser, isAdmin } = usePortal();
  const { work, error, choice, setChoice } = state;
  if (error) return <p role="alert" className="text-xs text-danger-700">کارهای باز این همکار خوانده نشد: {error}</p>;
  if (!work) return <p className="text-xs text-muted">در حال خواندن کارهای باز…</p>;
  if (work.items.length === 0) return <p className="text-xs text-muted">نقش یا کار بازی به نام این همکار نیست.</p>;
  const roles = work.items.filter((i) => i.kind === 'role');
  const open = work.items.filter((i) => i.kind === 'work');
  // The server refuses the same: nobody but an admin takes someone's roles over themselves.
  const candidates = employees.filter((e) => e.id !== user.id && e.isActive && e.hasAccount && (isAdmin || e.id !== currentUser?.id));
  return (
    <section aria-label="نقش‌ها و کارهای باز" className="p-4 rounded-2xl border border-amber-300 bg-amber-50 space-y-3 text-xs leading-relaxed">
      <p className="font-bold text-amber-900 flex items-center gap-1.5">
        <AlertTriangle className="w-4 h-4 shrink-0" /> {user.firstName} {user.lastName} نقش یا کار باز دارد
      </p>
      {roles.length > 0 && (
        <div>
          <p className="font-bold">نقش‌ها</p>
          <ul className="mt-1 space-y-1">{roles.map((i) => <ItemLine key={i.key} item={i} />)}</ul>
        </div>
      )}
      {open.length > 0 && (
        <div>
          <p className="font-bold">کارهای باز</p>
          <ul className="mt-1 space-y-1">{open.map((i) => <ItemLine key={i.key} item={i} />)}</ul>
        </div>
      )}
      <div>
        <label htmlFor="successor" className={labelClass}>جانشین *</label>
        <SearchableSelect id="successor" required value={choice} onChange={(e) => setChoice(e.target.value)} placeholder="چه کسی این‌ها را به عهده می‌گیرد؟" className="w-full px-3 py-2 rounded-xl border border-line bg-white text-sm">
          {mayLeave && <option value={NOBODY}>بدون جانشین</option>}
          {candidates.map((e) => (
            <option key={e.id} value={e.id}>{`${e.firstName} ${e.lastName}${e.position ? ` · ${e.position}` : ''}`}</option>
          ))}
        </SearchableSelect>
        <p className="mt-1 text-muted">
          {choice === NOBODY
            ? stallsWithout(work.items)
              ? 'درخواست‌هایی که با علامت قرمز آمده‌اند تا تعیین جانشین منتظر می‌مانند. بعداً هم از همین صفحه می‌توانید جانشین تعیین کنید.'
              : 'کاری متوقف نمی‌شود، ولی موردهای بالا بدون مسئول می‌ماند.'
            : 'نقش‌ها و کارهای بالا به نام جانشین می‌شود و به او اعلان می‌رسد.'}
        </p>
      </div>
    </section>
  );
};

/** For someone already gone: hands over what they left open, at once. */
export const LeftOpenWork: React.FC<{ user: UserProfile }> = ({ user }) => {
  const [round, setRound] = useState(0);
  return <LeftOpenWorkOnce key={round} user={user} onDone={() => setRound((r) => r + 1)} />;
};

const LeftOpenWorkOnce: React.FC<{ user: UserProfile; onDone: () => void }> = ({ user, onDone }) => {
  const state = useOpenWork(user.id, true);
  const [busy, setBusy] = useState(false);
  if (!state.work || state.work.items.length === 0) return null;
  const submit = async () => {
    if (!state.value) return;
    setBusy(true);
    try {
      const { left } = await api.post<{ left: OpenWorkItem[] }>(`/api/employees/${user.id}/handover`, { toId: state.value });
      toast.success('کارها سپرده شد.');
      if (left.length > 0) toast(`سپرده نشد و دستی باید پیگیری شود: ${openWorkText(left, toPersianDigits)}`, { duration: 12_000 });
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };
  // Work nobody can hand over (e.g. in a confidential meeting) is shown without a button that does nothing.
  if (!state.work.items.some((i) => i.moves)) {
    return <p className="text-xs text-muted leading-relaxed">هنوز به نام این همکار باز است و دستی باید پیگیری شود: {openWorkText(state.work.items, toPersianDigits)}.</p>;
  }
  return (
    <div className="space-y-2">
      <OpenWorkPanel user={user} state={state} mayLeave={false} />
      <button type="button" onClick={submit} disabled={busy || !state.value} className={primaryButtonClass}>
        <UserCheck className="w-4 h-4" /> {busy ? 'در حال سپردن...' : 'سپردن کارها به جانشین'}
      </button>
    </div>
  );
};

/** Asks for the successor before a colleague is switched off from a list. */
export const DeactivateModal: React.FC<{ user: UserProfile; onConfirm: (handoverTo: string | null) => Promise<void>; onClose: () => void }> = ({ user, onConfirm, onClose }) => {
  const state = useOpenWork(user.id, true);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="غیرفعال کردن همکار"
      subtitle={`${user.firstName} ${user.lastName}`}
      icon={<AlertTriangle className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button
            type="button"
            disabled={busy || state.value === undefined}
            onClick={async () => {
              if (state.value === undefined) return;
              setBusy(true);
              await onConfirm(state.value);
              onClose();
            }}
            className={primaryButtonClass}
          >
            {busy ? 'در حال انجام...' : 'غیرفعال کردن'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-ink-soft leading-relaxed">این همکار دیگر نمی‌تواند وارد شود و از دفتر تلفن و همه‌جا پنهان می‌شود.</p>
        <OpenWorkPanel user={user} state={state} />
      </div>
    </Modal>
  );
};
