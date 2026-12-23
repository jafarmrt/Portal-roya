import React, { useState } from 'react';
import { Award, Plus, ThumbsUp, X } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import type { UserProfile } from '../../../types';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { addButtonClass, Card } from './parts';

/** Skills with the colleagues who confirm them. Hidden while empty, except from those who can fill it in. */
export const SkillsCard: React.FC<{ user: UserProfile; own: boolean; canEdit: boolean; className?: string }> = ({ user, own, canEdit, className }) => {
  const { addSkill, removeSkill, endorseSkill, currentUser } = usePortal();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (user.skills.length === 0 && !canEdit) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    // The text stays when it could not be saved.
    if (await addSkill(user.id, { name: name.trim(), category: 'تخصصی' })) {
      setAdding(false);
      setName('');
    }
    setBusy(false);
  };

  const remove = (skill: UserProfile['skills'][number]) => {
    const lost = skill.endorsements > 0 ? ` ${toPersianDigits(skill.endorsements)} تأیید همکاران هم با آن پاک می‌شود.` : '';
    if (window.confirm(`مهارت «${skill.name}» حذف شود؟${lost}`)) void removeSkill(user.id, skill.id);
  };

  return (
    <Card
      title="مهارت‌ها"
      icon={<Award />}
      className={className}
      action={
        canEdit &&
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={addButtonClass}>
            <Plus className="w-3.5 h-3.5" /> افزودن مهارت
          </button>
        )
      }
    >
      {adding && (
        <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2 mb-3">
          <input autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} aria-label="عنوان مهارت" placeholder="مثلاً 3ds Max یا مذاکره" className={`${inputClass} !w-auto flex-1 min-w-[10rem]`} />
          <button type="submit" disabled={busy} className={primaryButtonClass}>ثبت</button>
          <button type="button" onClick={() => setAdding(false)} className={secondaryButtonClass}>انصراف</button>
        </form>
      )}
      {user.skills.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {user.skills.map((skill) => (
            <li key={skill.id} className="flex items-center gap-1.5 ps-3 pe-1.5 py-1 bg-surface rounded-full text-xs font-bold text-ink">
              <span dir="auto">{skill.name}</span>
              {own || !currentUser ? (
                <span className="flex items-center gap-1 px-1.5 py-1 text-muted" title="تعداد تأییدها">
                  <ThumbsUp className="w-3 h-3" aria-hidden /> {toPersianDigits(skill.endorsements)}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void endorseSkill(user.id, skill.id)}
                  aria-pressed={skill.endorsedByMe}
                  aria-label={`تأیید مهارت ${skill.name}، ${toPersianDigits(skill.endorsements)} تأیید`}
                  title={skill.endorsedByMe ? 'لغو تأیید' : 'تأیید این مهارت'}
                  className={`flex items-center gap-1 px-2 py-1 rounded-full transition-colors ${skill.endorsedByMe ? 'bg-action text-white' : 'bg-white text-brand hover:bg-red-50'}`}
                >
                  <ThumbsUp className="w-3 h-3" aria-hidden /> {toPersianDigits(skill.endorsements)}
                </button>
              )}
              {canEdit && (
                <button type="button" onClick={() => remove(skill)} aria-label={`حذف مهارت ${skill.name}`} className="p-1 rounded-full text-faint hover:text-danger-700">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !adding && <p className="text-xs text-muted leading-relaxed">{own ? 'مهارت‌هایتان را بنویسید تا همکاران بدانند در چه کاری می‌توانند از شما کمک بگیرند.' : 'مهارتی ثبت نشده است.'}</p>
      )}
    </Card>
  );
};
