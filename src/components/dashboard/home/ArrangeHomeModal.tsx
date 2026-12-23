import React, { useState } from 'react';
import { LayoutDashboard, Pin } from 'lucide-react';
import { EMPTY_HOME, HOME_CARDS, type HomeCardId, myHomeFrom } from '../../../../shared/homeCards';
import { usePortal } from '../../../context/PortalContext';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { HomeCardList } from './HomeCardList';

/** «چیدمان خانهٔ من»: the person's own order, what they hide and what they add, over the cards of their role. */
export const ArrangeHomeModal: React.FC<{ base: HomeCardId[]; shown: HomeCardId[]; offered: (id: HomeCardId) => boolean; onPin?: () => void; onClose: () => void }> = ({ base, shown, offered, onPin, onClose }) => {
  const { appSettings, setMyHome } = usePortal();
  const [cards, setCards] = useState(shown);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    if (await setMyHome(cards.join() === base.join() ? EMPTY_HOME : myHomeFrom(base, cards))) onClose();
    else setSaving(false);
  };
  return (
    <Modal
      title="چیدمان خانهٔ من"
      subtitle="فقط برای خودتان است. کار همیشه بالاتر از خبر می‌آید و کارت خالی جا نمی‌گیرد."
      icon={<LayoutDashboard className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" disabled={saving || cards.join() === base.join()} onClick={() => setCards(base)} className={`${secondaryButtonClass} ml-auto`}>
            چیدمان نقش من
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" disabled={saving || cards.join() === shown.join()} onClick={() => void save()} className={primaryButtonClass}>
            ذخیره
          </button>
        </>
      }
    >
      {onPin && (
        <button type="button" onClick={onPin} className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-brand-strong hover:underline">
          <Pin className="w-3.5 h-3.5" /> سنجاق کردن صفحه‌های پرکاربرد بالای خانه
        </button>
      )}
      <HomeCardList
        shown={cards}
        others={HOME_CARDS.map((c) => c.id).filter((id) => offered(id) && !cards.includes(id))}
        fixed={appSettings?.home?.fixed ?? []}
        rows={appSettings?.home?.rows ?? 2}
        removeLabel="پنهان کردن"
        onChange={setCards}
      />
    </Modal>
  );
};
