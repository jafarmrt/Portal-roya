import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { defaultFoundingMessage, yearsSince } from '../../../../shared/celebrations';
import { KUDOS_EMOJI_MAX, type KudosEmoji } from '../../../../shared/kudos';
import { fieldsOf, settingField } from '../../../../shared/settingsCentre';
import { SUGGESTION_BOXES, type SuggestionBox } from '../../../../shared/suggestions';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import { JalaliDateInput } from '../../common/JalaliDateInput';
import { inputClass, secondaryButtonClass } from '../../common/Modal';
import { EventArchive } from '../../event/EventArchive';
import { CreateEventForm } from '../../event/EventSettings';
import { hasEvent } from '../../event/types';
import { FeatureSwitch } from './MenuPages';
import { Card, PageLinks, Setting, SettingFrame, SettingNote } from './parts';
import { useSetting } from './store';

/** A list of names the pages filter by; removing one leaves what already carries it as it is. */
const NamesCard: React.FC<{ settingKey: string }> = ({ settingKey }) => {
  const { value: items, set } = useSetting<string[]>(settingKey);
  const [draft, setDraft] = useState('');
  const field = settingField(settingKey)!;
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    set(next);
  };
  return (
    <Card id={`settings-${settingKey}`} title={field.label} hint={field.hint}>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={item} className="flex items-center gap-1 p-2 bg-surface rounded-xl text-xs font-bold">
            <span className="flex-1">{item}</span>
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`بالا بردن ${item}`} className="p-1 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`پایین بردن ${item}`} className="p-1 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => set(items.filter((x) => x !== item))} disabled={items.length === 1} aria-label={`حذف ${item}`} className="p-1 text-danger-700 disabled:opacity-30"><X className="w-3.5 h-3.5" /></button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.trim();
          if (!name || items.includes(name)) return;
          set([...items, name]);
          setDraft('');
        }}
        className="flex gap-2"
      >
        <input aria-label={`مورد جدید در ${field.label}`} value={draft} maxLength={100} onChange={(e) => setDraft(e.target.value)} placeholder="مورد جدید" className={inputClass} />
        <button type="submit" className="px-3 rounded-xl bg-surface hover:bg-line" aria-label="افزودن"><Plus className="w-4 h-4" /></button>
      </form>
      <SettingNote settingKey={settingKey} />
    </Card>
  );
};

export const CategoriesPage: React.FC = () => (
  <>
    <p className="text-xs text-muted px-1">حذف یک دسته، چیزهایی را که قبلاً با آن ثبت شده‌اند تغییر نمی‌دهد.</p>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      {fieldsOf('categories').map((f) => <NamesCard key={f.key} settingKey={f.key} />)}
    </div>
  </>
);

/** The suggestion boxes: each has its own switch and the name colleagues see. */
export const BoxesPage: React.FC = () => {
  const { value: names, set } = useSetting<Record<SuggestionBox, { label: string; to: string }>>('portal.suggestionBoxNames');
  return (
    <Card
      title="صندوق‌های انتقادات و پیشنهادات"
      hint="صندوقی که خاموش شود پیام تازه نمی‌گیرد، ولی پیام‌های قبلی پاک نمی‌شوند و خوانندگانش (تا وقتی صندوق دیگر روشن است) آن‌ها را می‌بینند و پاسخ می‌دهند. اگر هر دو خاموش باشند، این بخش از منو برداشته می‌شود. خوانندگان را در «جدول دسترسی» تعیین کنید."
    >
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {SUGGESTION_BOXES.map((b) => {
          const key = `feature.${b.feature}`;
          const label = names[b.id].label || b.label;
          return (
            <li key={b.id} id={`settings-${key}`} className="p-3 rounded-xl bg-surface space-y-2 scroll-mt-28">
              <span className="block text-xs font-bold text-ink">{label}</span>
              <FeatureSwitch feature={b.feature} label={label} />
              <SettingNote settingKey={key} />
              {(['label', 'to'] as const).map((part) => (
                <label key={part} className="block">
                  <span className="block text-xs font-bold text-ink-soft mb-1">{part === 'label' ? 'نام صندوق' : 'پیام به چه کسی می‌رسد'}</span>
                  <input value={names[b.id][part]} maxLength={60} placeholder={b[part]} onChange={(e) => set({ ...names, [b.id]: { ...names[b.id], [part]: e.target.value } })} className={inputClass} />
                </label>
              ))}
            </li>
          );
        })}
      </ul>
      <div id="settings-portal.suggestionBoxNames" className="scroll-mt-28 space-y-1">
        <p className="text-xs text-faint">نام خالی یعنی همان نام پیش‌فرض.</p>
        <SettingNote settingKey="portal.suggestionBoxNames" />
      </div>
    </Card>
  );
};

export const OccasionsPage: React.FC = () => {
  const { value: date, set: setDate } = useSetting<string>('portal.foundingDate');
  const { value: message, set: setMessage } = useSetting<string>('portal.foundingMessage');
  const steps = settingField('portal.firstWeekSteps')!;
  return (
    <>
      <Card title="سالگرد تأسیس شرکت">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-5">
          <SettingFrame settingKey="portal.foundingDate" controlId="founding-date">
            <JalaliDateInput id="founding-date" value={date} onChange={setDate} defaultYear={1380} />
          </SettingFrame>
          <SettingFrame settingKey="portal.foundingMessage" controlId="founding-message" className="md:col-span-2">
            <textarea id="founding-message" rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={defaultFoundingMessage(Math.max(1, yearsSince(date)))} className={inputClass} />
          </SettingFrame>
        </div>
      </Card>
      <Card title={steps.section}>
        <Setting settingKey="portal.firstWeekSteps" />
      </Card>
    </>
  );
};

/** The ready-made emoji colleagues can send each other in «همکاران آنلاین». */
export const EmojisPage: React.FC = () => {
  const { value: list, set, problem } = useSetting<KudosEmoji[]>('portal.kudosEmojis');
  const edit = (index: number, part: 'emoji' | 'label', text: string) => set(list.map((e, i) => (i === index ? { ...e, [part]: text } : e)));
  return (
    <Card
      id="settings-portal.kudosEmojis"
      title="ایموجی‌های همکاران آنلاین"
      hint={`همکاران فقط همین ایموجی‌ها را می‌توانند برای هم بفرستند؛ متن آزاد وجود ندارد. برچسب در پیام گیرنده می‌آید، مثلاً «سارا احمدی برایتان 🌹 «تقدیم با گل» فرستاد». حداکثر ${toPersianDigits(KUDOS_EMOJI_MAX)} مورد.`}
    >
      <ul className="space-y-2 max-w-lg">
        {list.map((e, i) => (
          <li key={e.id} className="flex items-center gap-2">
            <input value={e.emoji} maxLength={16} onChange={(ev) => edit(i, 'emoji', ev.target.value)} aria-invalid={Boolean(problem) && !e.emoji.trim()} aria-label={`ایموجی ${toPersianDigits(i + 1)}`} className={`${inputClass} !w-16 text-center text-lg`} />
            <input value={e.label} maxLength={40} onChange={(ev) => edit(i, 'label', ev.target.value)} aria-invalid={Boolean(problem) && !e.label.trim()} aria-label={`برچسب ایموجی ${toPersianDigits(i + 1)}`} className={inputClass} />
            <button type="button" onClick={() => set(list.filter((_, j) => j !== i))} disabled={list.length <= 1} aria-label={`حذف ${e.label || 'ایموجی'}`} className="p-2 rounded-xl text-faint hover:bg-danger-50 hover:text-danger-700 disabled:opacity-40">
              <Trash2 className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>
      {list.length < KUDOS_EMOJI_MAX && (
        <button type="button" onClick={() => set([...list, { id: `e${Date.now().toString(36)}`, emoji: '', label: '' }])} className={secondaryButtonClass}><Plus className="w-3.5 h-3.5" /> افزودن ایموجی</button>
      )}
      <SettingNote settingKey="portal.kudosEmojis" />
    </Card>
  );
};

/** «سپاس» and «شروع روز» have pages of their own, with their reports beside their rules. */
/** «رویدادهای ویژه»: where an event is found once it is over and out of everyone's menu, and where the next one starts. */
export const EventsPage: React.FC = () => {
  const { specialEvent, featureOn, setActiveTab } = usePortal();
  if (!featureOn('specialEvents')) {
    return (
      <Card title="رویدادهای ویژه">
        <p className="text-sm text-muted">«رویدادهای ویژه» در «بخش‌های پرتال» خاموش است. نتیجه‌های قبلی پاک نشده‌اند و با روشن کردن آن برمی‌گردند.</p>
      </Card>
    );
  }
  if (!specialEvent) return null;
  if (!hasEvent(specialEvent)) return <CreateEventForm />;
  const { event } = specialEvent;
  const over = event.realPhase === 'ended';
  return (
    <>
      <Card title={event.title} hint={over ? 'این رویداد تمام شده و لینکش در منوی هیچ‌کس نیست. نتیجه‌ها، جدول‌ها و عکس‌ها از همین‌جا باز می‌شوند.' : `لینک این رویداد تا ${toPersianDigits(event.showUntil)} در منوست و بعد خودش برداشته می‌شود.`}>
        <PageLinks
          pages={[
            { title: over ? 'نتیجه‌ها و صفحهٔ رویداد' : 'صفحهٔ رویداد', hint: 'مسابقه‌ها، جدول‌ها، برنده‌ها، عکس تیم‌ها و تنظیم رویداد', open: () => setActiveTab('event') },
            { title: 'میز برگزارکننده', hint: 'نتیجه‌ها، نشان‌های پروفایل و اعتراض‌ها', open: () => setActiveTab('event', 'honors') },
          ]}
        />
      </Card>
      <EventArchive view={specialEvent} />
    </>
  );
};

export const ThanksSettingsPage: React.FC = () => {
  const { can, setActiveTab } = usePortal();
  const pages = [
    { tab: 'thanks-admin' as const, show: can('recognition.manage'), title: 'برنامهٔ سپاس', hint: 'سهمیه و سقف سکه‌ها، ارزش‌ها، گزارش همکاران و خزانه' },
    { tab: 'day-admin' as const, show: can('mood.manage'), title: 'برنامهٔ شروع روز', hint: 'بانک پرسش‌های روز و نوبت هر کدام' },
  ];
  return (
    <Card title="سپاس و شروع روز">
      <PageLinks pages={pages.filter((p) => p.show).map((p) => ({ ...p, open: () => setActiveTab(p.tab) }))} />
    </Card>
  );
};
