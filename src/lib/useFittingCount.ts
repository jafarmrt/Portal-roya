import { useLayoutEffect, useRef, useState } from 'react';

const GAP_PX = 4; // gap-1 between the buttons of the bar

/**
 * How many of the leading desktop entries fit on the bar. The bar measures an unseen copy of every button
 * (and of «بیشتر» and the pinned entries after it) and moves what does not fit into «بیشتر», so the
 * page never scrolls sideways, whatever the screen width, the badges or the person's pages.
 */
export function useFittingCount(count: number, signature: string) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [fitting, setFitting] = useState(count);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const fit = () => {
      const widths = Array.from(measure.children, (child) => Math.ceil(child.getBoundingClientRect().width));
      const pinned = widths.slice(count + 1).reduce((sum, width) => sum + GAP_PX + width, 0);
      const available = row.clientWidth - pinned;
      const lead = widths.slice(0, count);
      const all = lead.reduce((sum, width, i) => sum + width + (i > 0 ? GAP_PX : 0), 0);
      if (all <= available) {
        setFitting(count);
        return;
      }
      const more = widths[count] + GAP_PX;
      let used = 0;
      let n = 0;
      while (n < count && used + (n > 0 ? GAP_PX : 0) + lead[n] + more <= available) {
        used += (n > 0 ? GAP_PX : 0) + lead[n];
        n += 1;
      }
      setFitting(n);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [count, signature]);
  return { rowRef, measureRef, fitting: Math.min(fitting, count) };
}
