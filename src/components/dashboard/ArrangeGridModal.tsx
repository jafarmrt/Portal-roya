import React, { useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { gridCard, type GridCardId, gridOf, sameGrid } from '../../../shared/dashboardGrid';
import { usePortal } from '../../context/PortalContext';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { CardBoard } from './CardBoard';

/** «چیدمان داشبورد» with «اندازه و چینش کارت‌ها» on: the person's own places and widths of the cards. */
export const ArrangeGridModal: React.FC<{
  /** The cards on the page now, and those that have nothing to show today. */
  filled: readonly GridCardId[];
  empty: readonly GridCardId[];
  onClose: () => void;
}> = ({ filled, empty, onClose }) => {
  const { appSettings, setDashboardGrid } = usePortal();
  const grid = appSettings?.dashboardGrid;
  const start = gridOf(grid?.everyone);
  const saved = gridOf(grid?.everyone, grid?.mine);
  const [cards, setCards] = useState(saved);
  // As they were when the window opened: a card that fills up meanwhile does not move the others under the hand.
  const [shown] = useState(filled);
  const [resting] = useState(empty);
  const [busy, setBusy] = useState(false);
  const isStart = sameGrid(cards, start);

  const save = async () => {
    setBusy(true);
    const ok = await setDashboardGrid(cards, isStart);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      title="چیدمان داشبورد من"
      subtitle="این چیدمان فقط برای خودتان است"
      icon={<LayoutDashboard className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <>
          <button type="button" disabled={busy || isStart} onClick={() => setCards(start)} className={`${secondaryButtonClass} ml-auto`}>
            بازگشت به چیدمان پیش‌فرض
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" disabled={busy || sameGrid(cards, saved)} onClick={() => void save()} className={primaryButtonClass}>
            {busy ? 'در حال ذخیره...' : 'ذخیره'}
          </button>
        </>
      }
    >
      <p className="text-xs text-muted leading-relaxed mb-3">
        <span className="hidden sm:inline">کارت را بگیرید و روی جای تازه‌اش رها کنید. روی هر کارت انتخاب کنید چقدر از ردیف را بگیرد. اگر آخر ردیف جایی خالی بماند، کارت‌های همان ردیف پرش می‌کنند.</span>
        <span className="sm:hidden">کارت را از دستگیره‌اش بگیرید و روی جای تازه‌اش رها کنید. روی گوشی کارت‌ها به همین ترتیب زیر هم می‌آیند؛ اندازهٔ هر کارت فقط روی رایانه دیده می‌شود.</span>
      </p>
      <CardBoard cards={cards} shown={shown} onChange={setCards} />
      {resting.length > 0 && (
        <p className="mt-3 text-xs text-muted leading-relaxed">
          الان چیزی برای نشان دادن ندارند و جایی نمی‌گیرند: {resting.map((id) => gridCard(id).label).join('، ')}.
        </p>
      )}
    </Modal>
  );
};
