import { useEffect, useRef, useState } from 'react';

/**
 * Whether an element is laid out (not inside a `hidden` tab), followed with a
 * ResizeObserver. The boards use it to animate only when shown: react-chessboard
 * measures its squares to animate a move and throws when they have no width.
 */
export function useIsShown<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setShown(entry.contentRect.width > 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, shown] as const;
}
