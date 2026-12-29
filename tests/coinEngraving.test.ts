import { describe, expect, it } from 'vitest';
import { balancedLines, engravingLabel, engravingOf, fitLines } from '../src/components/thanks/coin3d/engraving';

// The back of the 3D «سپاس» coin: who gave it, what for, and when.

const from = { id: 'e1', name: 'سارا احمدی', avatar: '', position: '', department: '' };
const byLength = (text: string) => text.length;

describe('the engraving on a coin', () => {
  it('names the sender, the value and the Persian date, and never the message', () => {
    const card = { from, at: '2026-12-29T09:00:00.000Z', value: { id: 'learning', label: 'یادگیری', tone: 'teal' }, message: 'متن خصوصی' };
    const engraving = engravingOf(card as unknown as Parameters<typeof engravingOf>[0]);
    expect(engraving).toEqual({ name: 'سارا احمدی', reason: 'برای یادگیری', date: '۸ دی ۱۴۰۵' });
    expect(engravingLabel(engraving)).toBe('سکهٔ سپاس. پشت آن حک شده: از طرف سارا احمدی، برای یادگیری، ۸ دی ۱۴۰۵');
  });

  it('breaks a long text into even lines, with no lone word at the end', () => {
    expect(balancedLines('aaaa bbbb cccc dd', 14, byLength)).toEqual(['aaaa bbbb', 'cccc dd']);
    expect(balancedLines('aaaa', 14, byLength)).toEqual(['aaaa']);
  });

  it('makes a long name smaller until it fits, and stops at the smallest size', () => {
    const measure = (text: string, size: number) => text.length * size;
    const box = { width: 100, size: 20, min: 8, maxLines: 1 };
    expect(fitLines('aaaa', box, measure)).toEqual({ size: 20, lines: ['aaaa'] });
    expect(fitLines('aaaaaaaa', box, measure)).toEqual({ size: 12, lines: ['aaaaaaaa'] });
    expect(fitLines('a'.repeat(50), box, measure).size).toBe(8);
  });
});
