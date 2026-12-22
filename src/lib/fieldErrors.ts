import toast from 'react-hot-toast';
import { toPersianDigits } from './jalali';

/**
 * What is wrong with a field is written under that field, stays until the field is changed, and is tied to
 * it for screen readers (aria-invalid, aria-describedby). Two ways in, one look:
 *
 * - a form's own checks call `showFieldErrors({ [fieldId]: 'پیام' })`;
 * - the browser's checks (`required`, `type="email"`, `min`…) of every form are caught by
 *   `setUpFieldErrors`, in place of the browser's bubble, which is in the browser's language and soon gone.
 *
 * The message is added to the page here and not by each form's rendering, so a form needs nothing more
 * than ids on its fields. It is always the last thing in its place, where React does not mind it.
 */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;
interface Shown {
  field: HTMLElement;
  /** A change anywhere in here takes the message away. */
  area: HTMLElement;
  message: HTMLElement;
  restore: () => void;
}

const shown = new Map<HTMLElement, Shown>();
let nextId = 0;

const isControl = (el: Element): el is Control => el.matches('input, select, textarea, button');
const focusTarget = (field: HTMLElement) => (isControl(field) ? field : field.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button'));

/** Where a field's message goes: at the end of the block that holds its label, or right after the field. */
function place(field: HTMLElement, message: HTMLElement): HTMLElement {
  if (!isControl(field)) {
    field.append(message);
    return field;
  }
  const label = field.labels?.[0];
  const block = label?.parentElement;
  if (label && block && !label.contains(field) && block.contains(field)) {
    block.append(message);
    return block;
  }
  // No label of its own block (an aria-label, or a label around the field): below the whole row it sits in.
  let row: HTMLElement = label ?? field;
  for (let parent = row.parentElement; parent && !parent.matches('form, fieldset, section, li, [role=dialog]'); parent = parent.parentElement) {
    const { display, position, flexDirection } = getComputedStyle(parent);
    const inRow = (display.includes('flex') && !flexDirection.startsWith('column')) || display.includes('grid') || display === 'contents' || position === 'relative';
    if (!inRow) break;
    row = parent;
  }
  // A form that is itself one row («نام واحد» and its button) gets the message below it.
  const { parentElement: holder } = row;
  if (holder?.matches('form') && getComputedStyle(holder).display.includes('flex')) row = holder;
  row.after(message);
  return row;
}

function clear(entry: Shown) {
  entry.message.remove();
  entry.restore();
  shown.delete(entry.field);
}

function show(field: HTMLElement, text: string) {
  const old = shown.get(field);
  if (old) clear(old);
  const message = document.createElement('p');
  message.id = `field-error-${++nextId}`;
  message.className = 'field-error';
  message.textContent = text;
  const area = place(field, message);
  const target = focusTarget(field);
  const before = { invalid: target?.getAttribute('aria-invalid') ?? null, describedBy: target?.getAttribute('aria-describedby') ?? null };
  target?.setAttribute('aria-invalid', 'true');
  target?.setAttribute('aria-describedby', [before.describedBy, message.id].filter(Boolean).join(' '));
  const put = (name: string, value: string | null) => (value === null ? target?.removeAttribute(name) : target?.setAttribute(name, value));
  shown.set(field, {
    field,
    area,
    message,
    restore: () => {
      put('aria-invalid', before.invalid);
      put('aria-describedby', before.describedBy);
    },
  });
}

/** Brings the first wrong field into view, with its message, and puts the cursor in it. */
function goTo(field: HTMLElement) {
  const message = shown.get(field)?.message;
  message?.setAttribute('role', 'alert');
  focusTarget(field)?.focus({ preventScroll: true });
  (message ?? field).scrollIntoView({ block: 'center' });
}

const isVisible = (el: HTMLElement) => el.getClientRects().length > 0;

/**
 * Shows each problem under its field and goes to the first one. The keys are the ids of the fields (or of
 * a box around several, such as a group of choices), in the form's order; an empty value means the field is
 * fine. Returns whether anything is wrong, so a form can stop: `if (showFieldErrors({…})) return;`
 */
export function showFieldErrors(problems: Record<string, string | false | null | undefined>): boolean {
  let first: HTMLElement | null = null;
  let wrong = false;
  for (const [id, text] of Object.entries(problems)) {
    const field = document.getElementById(id);
    const old = field && shown.get(field);
    if (old) clear(old);
    if (!text) continue;
    if (field && isVisible(field)) {
      show(field, text);
      first ??= field;
    } else if (!wrong) toast.error(text); // Never silent, even when the field is not on the page now.
    wrong = true;
  }
  if (first) goTo(first);
  return wrong;
}

/** For fields that change without an input event (a date or a person picked from a list). */
export function fieldChanged(el: Element | null) {
  if (!el) return;
  for (const entry of [...shown.values()]) {
    if (!entry.field.isConnected) shown.delete(entry.field);
    else if (entry.area.contains(el)) clear(entry);
  }
}

/** What the browser found wrong, in Persian. */
function browserProblem(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, asChoice: boolean): string {
  const v = el.validity;
  const attr = (name: string) => toPersianDigits(el.getAttribute(name) ?? '');
  if (v.valueMissing) {
    if (el.type === 'checkbox') return 'این مورد را تأیید کنید.';
    return asChoice ? 'یک گزینه را انتخاب کنید.' : 'این مورد را پر کنید.';
  }
  if (v.tooShort) return `دست‌کم ${attr('minlength')} نویسه بنویسید.`;
  if (v.tooLong) return `حداکثر ${attr('maxlength')} نویسه بنویسید.`;
  if (v.badInput) return 'مقدار را درست وارد کنید.';
  if (v.rangeUnderflow) return `کمترین مقدار ${attr('min')} است.`;
  if (v.rangeOverflow) return `بیشترین مقدار ${attr('max')} است.`;
  if (v.stepMismatch) return `مقدار باید مضربی از ${attr('step') || toPersianDigits(1)} باشد.`;
  if (v.typeMismatch) return el.type === 'email' ? 'نشانی ایمیل درست نیست.' : 'نشانی اینترنتی درست نیست؛ با https:// شروع می‌شود.';
  if (v.patternMismatch) return el.title || 'این مقدار درست نیست.';
  return el.validationMessage;
}

/** Catches the browser's own checks in every form of the portal; called once, when it starts. */
export function setUpFieldErrors() {
  let first: HTMLElement | null = null;
  document.addEventListener(
    'invalid',
    (e) => {
      const el = e.target as HTMLInputElement;
      e.preventDefault();
      let field: HTMLElement = el;
      let asChoice = el.matches('select, [type=radio]');
      if (el.getAttribute('aria-hidden') === 'true') {
        // The hidden twin of a SearchableSelect: the button before it is what people see.
        const button = el.previousElementSibling;
        if (button instanceof HTMLElement) field = button;
        asChoice = true;
      } else if (el.type === 'radio') {
        // Every radio of a group reports; the group gets one message.
        field = el.closest<HTMLElement>('fieldset, [role=radiogroup]') ?? el;
        if (field === first) return;
      }
      const text = browserProblem(el, asChoice);
      if (!isVisible(field)) {
        if (!first) toast.error(text);
        return;
      }
      show(field, text);
      if (first) return;
      first = field;
      // After every field of the form has reported.
      setTimeout(() => {
        if (first) goTo(first);
        first = null;
      });
    },
    true,
  );
  const changed = (e: Event) => fieldChanged(e.target as Element);
  document.addEventListener('input', changed, true);
  document.addEventListener('change', changed, true);
}
