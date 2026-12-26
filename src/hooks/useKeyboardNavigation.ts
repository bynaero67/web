import { useCallback, useState } from 'react';

export function useKeyboardNavigation(itemCount: number, isDisabledAt?: (index: number) => boolean) {
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const findNextEnabled = useCallback(
    (start: number, delta: 1 | -1): number => {
      if (itemCount <= 0) return -1;
      let idx = start;
      for (let i = 0; i < itemCount; i += 1) {
        idx = (idx + delta + itemCount) % itemCount;
        if (!isDisabledAt || !isDisabledAt(idx)) {
          return idx;
        }
      }
      return -1;
    },
    [isDisabledAt, itemCount]
  );

  const moveNext = useCallback(() => {
    setActiveIndex((prev) => findNextEnabled(prev < 0 ? -1 : prev, 1));
  }, [findNextEnabled]);

  const movePrev = useCallback(() => {
    setActiveIndex((prev) => findNextEnabled(prev < 0 ? 0 : prev, -1));
  }, [findNextEnabled]);

  const moveFirst = useCallback(() => {
    setActiveIndex(findNextEnabled(-1, 1));
  }, [findNextEnabled]);

  const moveLast = useCallback(() => {
    setActiveIndex(findNextEnabled(0, -1));
  }, [findNextEnabled]);

  return {
    activeIndex,
    setActiveIndex,
    moveNext,
    movePrev,
    moveFirst,
    moveLast,
  };
}
