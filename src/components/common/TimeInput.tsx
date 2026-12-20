import React, { useEffect, useState } from 'react';
import { toLatinDigits, toPersianDigits } from '../../lib/jalali';
import { readTime } from '../../../shared/time';
import { inputClass } from './Modal';

interface TimeInputProps {
  id?: string;
  /** HH:mm (24-hour, Latin digits) or ''. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
}

/**
 * A time of day the portal's way: Persian digits and 24 hours, whatever the browser's own clock format is
 * (the native field shows «--:-- --» with AM/PM on many computers).
 */
export const TimeInput: React.FC<TimeInputProps> = ({ id, value, onChange, placeholder = '۱۰:۰۰', 'aria-label': ariaLabel }) => {
  const [text, setText] = useState(toPersianDigits(value));
  // A value set from outside (a series' usual time) shows as it is.
  useEffect(() => {
    setText((t) => (readTime(t) === value ? t : toPersianDigits(value)));
  }, [value]);
  const read = readTime(text);
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      autoComplete="off"
      className={`${inputClass} text-left ${read === null ? 'border-danger-500' : ''}`}
      value={text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-invalid={read === null}
      maxLength={5}
      onChange={(e) => {
        const next = toPersianDigits(toLatinDigits(e.target.value));
        setText(next);
        const time = readTime(next);
        // Only a whole time is passed on while typing; «۱» alone waits for the next digit or the end.
        if (time !== null && (time === '' || /^\d{1,2}:\d{2}$/.test(toLatinDigits(next).trim()) || toLatinDigits(next).trim().length >= 3)) onChange(time);
      }}
      onBlur={() => {
        const time = readTime(text);
        if (time === null) return;
        setText(toPersianDigits(time));
        onChange(time);
      }}
    />
  );
};
