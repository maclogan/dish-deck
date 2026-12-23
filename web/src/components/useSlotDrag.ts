import { useEffect, useRef, useState } from "preact/hooks";

/**
 * Press and hold a meal on This week, then drag it onto another lunch or dinner.
 *
 * - The hold (HOLD_MS) is what tells a drag apart from scrolling: moving more than SLOP before it
 *   fires lets the page scroll as usual.
 * - Once dragging, touchmove is cancelled so the page doesn't scroll under the finger; holding near
 *   the top or bottom edge scrolls it instead, so a meal can go to any day.
 * - Drop targets are any element with `data-slot="YYYY-MM-DD|lunch"`.
 */

const HOLD_MS = 350;
const SLOP = 10;
/** How close to the top, or to whatever covers the bottom of the list, auto-scroll starts. */
const EDGE = 64;

export interface DragView {
  from: string;
  name: string;
  x: number;
  y: number;
  /** The slot under the finger, or null. */
  over: string | null;
}

interface Live {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  from: string;
  name: string;
  dragging: boolean;
  over: string | null;
  timer?: number;
  raf?: number;
}

function slotAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-slot]");
  return el?.dataset.slot ?? null;
}

export function useSlotDrag(
  onDrop: (from: string, to: string) => void,
  /** The y where the list stops being visible (above a sticky button bar, say); defaults to the window's bottom. */
  bottomEdge?: () => number,
) {
  const [view, setView] = useState<DragView | null>(null);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const ctl = useRef<ReturnType<typeof makeController> | null>(null);
  const edgeRef = useRef(bottomEdge);
  edgeRef.current = bottomEdge;
  if (!ctl.current) ctl.current = makeController(setView, (from, to) => dropRef.current(from, to), () => edgeRef.current?.() ?? window.innerHeight);
  useEffect(() => () => ctl.current?.stop(), []);

  return { view, start: ctl.current.start, wasDrag: ctl.current.wasDrag };
}

function makeController(setView: (v: DragView | null) => void, drop: (from: string, to: string) => void, bottomEdge: () => number) {
  let live: Live | null = null;
  let justDragged = false;

  const show = (l: Live) => setView({ from: l.from, name: l.name, x: l.x, y: l.y, over: l.over });

  const tick = () => {
    const l = live;
    if (!l?.dragging) return;
    const bottom = Math.min(bottomEdge(), window.innerHeight);
    const dy = l.y < EDGE ? -(EDGE - l.y) : l.y > bottom - EDGE ? Math.min(l.y - (bottom - EDGE), EDGE * 1.5) : 0;
    if (dy) {
      window.scrollBy(0, dy * 0.3);
      const over = slotAt(l.x, l.y);
      if (over !== l.over) {
        l.over = over;
        show(l);
      }
    }
    l.raf = requestAnimationFrame(tick);
  };

  const move = (e: PointerEvent) => {
    const l = live;
    if (!l || e.pointerId !== l.pointerId) return;
    l.x = e.clientX;
    l.y = e.clientY;
    if (!l.dragging) {
      // Moved before the hold finished: it's a scroll, not a drag.
      if (Math.hypot(l.x - l.startX, l.y - l.startY) > SLOP) stop();
      return;
    }
    e.preventDefault();
    l.over = slotAt(l.x, l.y);
    show(l);
  };

  const up = (e: PointerEvent) => {
    const l = live;
    if (!l || e.pointerId !== l.pointerId) return;
    const { dragging, from, over } = l;
    stop();
    if (!dragging) return;
    // The tap that ends a drag shouldn't also open the slot.
    justDragged = true;
    setTimeout(() => (justDragged = false), 400);
    if (over && over !== from) drop(from, over);
  };

  const cancel = (e: PointerEvent) => {
    if (live && e.pointerId === live.pointerId) stop();
  };

  const block = (e: TouchEvent) => {
    if (live?.dragging && e.cancelable) e.preventDefault();
  };

  function stop() {
    const l = live;
    if (!l) return;
    clearTimeout(l.timer);
    if (l.raf) cancelAnimationFrame(l.raf);
    live = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    document.removeEventListener("touchmove", block);
    document.body.classList.remove("slot-dragging");
    setView(null);
  }

  function start(e: PointerEvent, from: string, name: string) {
    if (live || (e.pointerType === "mouse" && e.button !== 0)) return;
    const l: Live = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, from, name, dragging: false, over: from };
    l.timer = window.setTimeout(() => {
      if (live !== l) return;
      l.dragging = true;
      navigator.vibrate?.(15);
      document.body.classList.add("slot-dragging");
      show(l);
      l.raf = requestAnimationFrame(tick);
    }, HOLD_MS);
    live = l;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    document.addEventListener("touchmove", block, { passive: false });
  }

  return { start, stop, wasDrag: () => justDragged };
}
