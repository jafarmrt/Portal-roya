import React, { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, LayoutDashboard } from 'lucide-react';
import { DASHBOARD_LAYOUT, DASHBOARD_ZONE_LABELS, dashboardOrder, type DashboardCardKey, type DashboardZone } from '../../../shared/dashboard';
import { moveTo } from '../../../shared/dashboardGrid';
import { usePortal } from '../../context/PortalContext';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { useCardDrag } from './useCardDrag';

const cardInfo = (id: DashboardCardKey) => DASHBOARD_LAYOUT.find((c) => c.id === id)!;

/** The cards in their order, each dragged or moved with its buttons, and a small picture of how a computer screen will look. */
export const DashboardOrderList: React.FC<{ order: DashboardCardKey[]; shown: DashboardCardKey[]; onChange: (order: DashboardCardKey[]) => void }> = ({ order, shown, onChange }) => {
  const visible = order.filter((id) => shown.includes(id));
  // Swaps the card with its visible neighbour; hidden cards in between stay where they are.
  const move = (id: DashboardCardKey, delta: -1 | 1) => {
    const neighbour = visible[visible.indexOf(id) + delta];
    if (!neighbour) return;
    onChange(order.map((c) => (c === id ? neighbour : c === neighbour ? id : c)));
  };
  const { cardProps, cardClass } = useCardDrag<DashboardCardKey>((id, target) => onChange(moveTo(order, id, target)));
  return (
    <>
      <ol className="space-y-1.5">
        {visible.map((id, i) => {
          const info = cardInfo(id);
          return (
            <li key={id} {...cardProps(id)} className={`flex items-center gap-2 p-2.5 bg-surface rounded-xl sm:cursor-grab ${cardClass(id)}`}>
              <span data-drag-handle aria-hidden="true" className="touch-none cursor-grab p-1 -m-1 text-faint"><GripVertical className="w-4 h-4" /></span>
              <span className="w-5 text-center text-xs font-bold text-faint tabular-nums">{(i + 1).toLocaleString('fa-IR')}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-ink">{info.label}</span>
                <span className="hidden lg:block text-xs text-faint">{DASHBOARD_ZONE_LABELS[info.zone]}</span>
              </span>
              <button type="button" onClick={() => move(id, -1)} disabled={i === 0} aria-label={`بالا بردن ${info.label}`} className="p-1.5 rounded-lg hover:bg-white disabled:opacity-30">
                <ArrowUp className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => move(id, 1)} disabled={i === visible.length - 1} aria-label={`پایین بردن ${info.label}`} className="p-1.5 rounded-lg hover:bg-white disabled:opacity-30">
                <ArrowDown className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ol>
      <LayoutPreview order={visible} />
    </>
  );
};

interface DashboardLayoutModalProps {
  /** The cards to list; the others keep their place in the saved order. */
  shown: DashboardCardKey[];
  onClose: () => void;
}

/**
 * «چیدمان داشبورد»: cards are dragged or move up and down; none can be hidden. Cards not listed (switched off, or
 * with nothing to show) keep their place in the saved order. A small picture shows how a computer
 * screen will look.
 */
export const DashboardLayoutModal: React.FC<DashboardLayoutModalProps> = ({ shown, onClose }) => {
  const { appSettings, setDashboardOrder } = usePortal();
  const adminOrder = appSettings?.dashboardDefaultOrder ?? [];
  const saved = dashboardOrder(appSettings?.dashboardOrder ?? [], adminOrder);
  const fallback = dashboardOrder([], adminOrder);
  const [order, setOrder] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(order) !== JSON.stringify(saved);
  const isDefault = JSON.stringify(order) === JSON.stringify(fallback);

  const save = async () => {
    setBusy(true);
    const next = isDefault ? [] : order;
    const ok = await setDashboardOrder(next);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      title="چیدمان داشبورد من"
      subtitle="این ترتیب فقط برای خودتان است"
      icon={<LayoutDashboard className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" disabled={busy || isDefault} onClick={() => setOrder(fallback)} className={`${secondaryButtonClass} ml-auto`}>
            بازگشت به چیدمان پیش‌فرض
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" disabled={busy || !changed} onClick={() => void save()} className={primaryButtonClass}>
            {busy ? 'در حال ذخیره...' : 'ذخیره'}
          </button>
        </>
      }
    >
      <p className="text-xs text-muted leading-relaxed mb-3">
        کارت را بگیرید و روی جای تازه‌اش رها کنید، یا با دکمه‌ها جابه‌جا کنید. روی گوشی کارت‌ها دقیقاً به همین ترتیب زیر هم می‌آیند. روی کامپیوتر هر کارت در بخش خودش از صفحه می‌ماند و در همان بخش به همین ترتیب چیده می‌شود.
      </p>
      <DashboardOrderList order={order} shown={shown} onChange={setOrder} />
    </Modal>
  );
};

/** How a computer screen will look: the top row, then the wide column (right) and the side column (left). */
export const LayoutPreview: React.FC<{ order: DashboardCardKey[] }> = ({ order }) => {
  const zone = (z: DashboardZone) => order.filter((id) => cardInfo(id).zone === z);
  const box = (id: DashboardCardKey) => (
    <div key={id} className="px-1.5 py-1 bg-white border border-line rounded-md text-xs font-bold text-ink-soft truncate">
      {cardInfo(id).label}
    </div>
  );
  return (
    <figure className="mt-4 hidden sm:block" aria-label="پیش‌نمایش روی کامپیوتر">
      <figcaption className="text-xs font-bold text-muted mb-1.5">پیش‌نمایش روی کامپیوتر</figcaption>
      <div className="p-2 bg-surface rounded-xl space-y-1.5" aria-hidden="true">
        <div className="h-5 rounded-md bg-gradient-to-l from-brand-deep to-red-500 opacity-80" />
        <div className="space-y-1">{zone('top').map(box)}</div>
        <div className="grid grid-cols-3 gap-1.5">
          <div className="col-span-2 space-y-1">{zone('main').map(box)}</div>
          <div className="space-y-1">{zone('side').map(box)}</div>
        </div>
      </div>
    </figure>
  );
};
