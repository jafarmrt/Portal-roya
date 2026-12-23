// A page holding changes that are not saved yet asks before another page takes its place.

let guard: (() => boolean) | null = null;

/** `mayLeave` answers true when there is nothing to lose or the person agrees; returns the way to take it away. */
export function setLeaveGuard(mayLeave: () => boolean) {
  guard = mayLeave;
  return () => {
    if (guard === mayLeave) guard = null;
  };
}

export const mayLeavePage = () => guard === null || guard();
