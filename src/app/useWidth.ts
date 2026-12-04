import { useEffect, useRef, useState } from "react";

/** Pixel width of the element behind `ref`, so an SVG viewBox can match it and text stays at its real font size on phones. */
export function useWidth(initial = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}
