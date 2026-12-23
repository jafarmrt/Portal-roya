import { toPersianDigits } from '../../../lib/jalali';
import type { Deputyship } from '../../../../shared/recruitment';
import type { KudosEmoji } from '../../../../shared/kudos';
import type { TemplateItem } from '../../../../shared/onboarding';
import { validFormat, validOcrLanguages } from '../../../../shared/meetings';
import { settingField } from '../../../../shared/settingsCentre';
import type { ExternalSystem } from '../../../types';

/** A value as it is saved: without the spaces and empty lines left over from typing. */
export function cleaned(key: string, value: unknown): unknown {
  const field = settingField(key);
  if (field?.kind === 'lines') return [...new Set((value as string[]).map((line) => line.trim()).filter(Boolean))];
  if (key.startsWith('role.')) {
    const role = value as { name: string; description: string };
    return { ...role, name: role.name.trim(), description: role.description.trim() };
  }
  if (key === 'portal.kudosEmojis') return (value as KudosEmoji[]).map((e) => ({ ...e, emoji: e.emoji.trim(), label: e.label.trim() }));
  return typeof value === 'string' ? value.trim() : value;
}

/** What is wrong with a value being typed, before the server is asked; undefined when it can be saved. */
export function problemWith(key: string, value: unknown): string | undefined {
  const field = settingField(key);
  const fa = toPersianDigits;
  switch (field?.kind) {
    case 'number':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < field.min || value > field.max) return `عددی از ${fa(field.min)} تا ${fa(field.max)} بنویسید.`;
      break;
    case 'days':
      if ((value as number[]).length === 0) return 'دست‌کم یک روز بگذارید.';
      break;
    case 'lines': {
      const lines = cleaned(key, value) as string[];
      if (lines.length > field.count) return `حداکثر ${fa(field.count)} خط.`;
      if (lines.some((line) => line.length > field.max)) return `هر خط حداکثر ${fa(field.max)} حرف.`;
      break;
    }
  }
  if (key === 'meetings.internalNumberFormat' || key === 'meetings.externalNumberFormat') return validFormat(value as string) ? undefined : 'باید {n} یا {n2} یا {n3} داشته باشد.';
  if (key === 'meetings.ocrLanguages') return validOcrLanguages((value as string).trim()) ? undefined : 'مثل fas یا fas+eng بنویسید.';
  if (key === 'org.deputies' && (value as Deputyship[]).some((d) => !d.title.trim())) return 'نام هر معاونت را بنویسید.';
  if (key === 'portal.kudosEmojis' && (value as KudosEmoji[]).some((e) => !e.emoji.trim() || !e.label.trim())) return 'هر ردیف یک ایموجی و یک برچسب می‌خواهد.';
  if (key === 'recruitment.onboardingTemplate' && (value as TemplateItem[]).some((t) => !t.title.trim())) return 'عنوان هر آیتم را بنویسید.';
  if (key === 'systems.systems' && (value as ExternalSystem[]).some((s) => !s.name.trim())) return 'نام هر سامانه را بنویسید.';
  if (key.startsWith('role.') && !(value as { name: string }).name.trim()) return 'نام سطح دسترسی را بنویسید.';
  return undefined;
}
