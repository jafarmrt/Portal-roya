import { toPersianDigits } from '../../shared/jalali.js';

/** «نرگس شاکری، علی رضایی و ۲ نفر دیگر». */
export function namesInShort(names: string[], max = 2) {
  const all = [...new Set(names.filter(Boolean))];
  if (all.length > max + 1) return `${all.slice(0, max).join('، ')} و ${toPersianDigits(all.length - max)} نفر دیگر`;
  return all.length <= 1 ? all.join('') : `${all.slice(0, -1).join('، ')} و ${all.at(-1)}`;
}
