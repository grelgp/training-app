// Reordering the exercises of a workout. Holding a title folds every card to its name, around the
// finger; the card held then follows it, the others make room, and letting go unfolds them all.
// The cards stay in the page meanwhile (CSS folds them): a finger's moves are lost once the element
// it touched is gone.

/** How long a title is held, ms: a little less than Android's own long press. */
const HOLD = 400;
/** Moving further than this before that, px, is a scroll. */
const SLOP = 10;
/** The page scrolls while the finger is this close to the top or bottom bar, px, up to SPEED px/s. */
const EDGE = 64;
const SPEED = 900;

export interface Row {
  top: number;
  height: number;
}

/**
 * The place row `from` takes once moved by `dy`: it passes a row when it covers half of it, so
 * rows of different heights (supersets) swap where it looks right.
 */
export function dropIndex(rows: readonly Row[], from: number, dy: number): number {
  const r = rows[from];
  if (!r) return from;
  const top = r.top + dy,
    end = top + r.height;
  let to = from;
  rows.forEach((o, k) => {
    const mid = o.top + o.height / 2;
    if (k > from && end > mid) to++;
    if (k < from && top < mid) to--;
  });
  return to;
}

export interface SortHost {
  /** The list whose children are the cards, null when they can't be moved now. */
  list(): HTMLElement | null;
  /** A card was picked up. */
  onLift(): void;
  /** Card `from` was dropped at place `to`: redraw the list. */
  onMove(from: number, to: number): void;
}

interface Press {
  id: number;
  x: number;
  y: number;
  card: HTMLElement;
  timer: ReturnType<typeof setTimeout>;
}

interface Drag {
  id: number;
  list: HTMLElement;
  cards: HTMLElement[];
  /** Folded cards, from the top of the list. */
  rows: Row[];
  gap: number;
  from: number;
  to: number;
  /** The finger: where it picked the card up, and now. */
  y0: number;
  y: number;
  /** The page's scroll before folding, to go back to when nothing moved. */
  scroll0: number;
  frame: number;
  t: number;
}

let host: SortHost;
let press: Press | null = null;
let drag: Drag | null = null;

const bar = (s: string): DOMRect | undefined => document.querySelector(s)?.getBoundingClientRect();
/** The part of the screen between the workout's header and its bottom bar. */
const view = (): [number, number] => [bar('.ed-h')?.bottom ?? 0, bar('.ed-b')?.top ?? innerHeight];

function endPress(): void {
  if (press) clearTimeout(press.timer);
  press = null;
}

function lift(): void {
  const p = press,
    list = host.list();
  endPress();
  if (!p || !list || !p.card.isConnected) return;
  const cards = [...list.children] as HTMLElement[],
    from = cards.indexOf(p.card);
  if (from < 0 || cards.length < 2) return;
  const scroll0 = scrollY;
  // Closes the keyboard.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  host.onLift();
  document.body.classList.add('sorting');
  p.card.classList.add('lift');
  // Put the folded card under the finger: scroll there, or push the list down when the page is
  // already at its top (the list has room below, in CSS).
  const r = p.card.getBoundingClientRect(),
    want = scrollY + r.top + r.height / 2 - p.y;
  if (want < 0) list.style.paddingTop = -want + 'px';
  scrollTo(0, Math.max(0, want));
  const top = list.getBoundingClientRect().top,
    rows = cards.map((c) => {
      const o = c.getBoundingClientRect();
      return { top: o.top - top, height: o.height };
    }),
    a = rows[0] as Row,
    b = rows[1] as Row;
  drag = { id: p.id, list, cards, rows, gap: b.top - a.top - a.height, from, to: from, y0: p.y, y: p.y, scroll0, frame: 0, t: 0 };
  try {
    navigator.vibrate?.(15);
  } catch {
    /* no vibration on this device */
  }
  drag.frame = requestAnimationFrame(tick);
  place(drag);
}

/** The card under the finger, inside the list, and the others out of its way. */
function place(d: Drag): void {
  const r = d.rows[d.from] as Row,
    first = d.rows[0] as Row,
    last = d.rows.at(-1) as Row,
    y = d.y - r.height / 2 - d.list.getBoundingClientRect().top,
    dy = Math.min(last.top + last.height - r.height, Math.max(first.top, y)) - r.top;
  d.to = dropIndex(d.rows, d.from, dy);
  d.cards.forEach((c, k) => {
    const by = r.height + d.gap,
      move = k === d.from ? dy : k > d.from && k <= d.to ? -by : k < d.from && k >= d.to ? by : 0;
    c.style.transform = move ? `translateY(${move}px)` : '';
  });
}

/** Every frame of a drag: scroll when the finger is near an edge, as long as there are rows that way. */
function tick(t: number): void {
  const d = drag;
  if (!d) return;
  const sec = d.t ? Math.min(0.05, (t - d.t) / 1000) : 0,
    [lo, hi] = view(),
    top = d.list.getBoundingClientRect().top,
    first = d.rows[0] as Row,
    last = d.rows.at(-1) as Row;
  d.t = t;
  // Only once the finger went that way: a title held near an edge must not scroll by itself.
  const up = d.y < d.y0 - SLOP ? Math.min(1, (lo + EDGE - d.y) / EDGE) : 0,
    down = d.y > d.y0 + SLOP ? Math.min(1, (d.y - hi + EDGE) / EDGE) : 0;
  if (up > 0 && top + first.top < lo + d.gap) scrollBy(0, -Math.ceil(up * SPEED * sec));
  else if (down > 0 && top + last.top + last.height > hi - d.gap) scrollBy(0, Math.ceil(down * SPEED * sec));
  place(d);
  d.frame = requestAnimationFrame(tick);
}

/** Unfold the cards. `drop` keeps the new place; else everything goes back as it was. */
function end(drop: boolean): void {
  const d = drag;
  if (!d) return;
  if (drop) place(d);
  const h = (d.rows[d.from] as Row).height,
    [lo, hi] = view(),
    // Where the card is, out from under the bars.
    at = Math.max(lo + d.gap, Math.min(hi - d.gap - h, d.cards[d.from]?.getBoundingClientRect().top ?? 0)),
    moved = drop && d.to !== d.from;
  stopSort();
  if (!d.list.isConnected) return;
  if (!moved) {
    scrollTo(0, d.scroll0);
    return;
  }
  host.onMove(d.from, d.to);
  // The card unfolds where it was dropped.
  const c = d.list.children[d.to];
  if (c) scrollBy(0, c.getBoundingClientRect().top - at);
}

/** Forget any press or drag, for a screen that is about to change. */
export function stopSort(): void {
  endPress();
  const d = drag;
  drag = null;
  if (!d) return;
  cancelAnimationFrame(d.frame);
  document.body.classList.remove('sorting');
  d.list.style.paddingTop = '';
  for (const c of d.cards) {
    c.classList.remove('lift');
    c.style.transform = '';
  }
}

export function initSort(h: SortHost): void {
  host = h;
  document.addEventListener('pointerdown', (e) => {
    if (drag) return;
    endPress();
    const t = e.target as Element,
      card = t.closest('.ex-h,.ss-h') && !t.closest('button') ? t.closest<HTMLElement>('.ex') : null;
    if (!card || !e.isPrimary || e.button || !host.list()) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, card, timer: setTimeout(lift, HOLD) };
  });
  document.addEventListener('pointermove', (e) => {
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) endPress();
    if (drag?.id === e.pointerId) drag.y = e.clientY;
  });
  document.addEventListener('pointerup', (e) => {
    if (press?.id === e.pointerId) endPress();
    if (drag?.id === e.pointerId) {
      drag.y = e.clientY;
      end(true);
    }
  });
  // The browser took the finger over to scroll, or the phone did (a call, another app).
  document.addEventListener('pointercancel', (e) => {
    if (press?.id === e.pointerId) endPress();
    if (drag?.id === e.pointerId) end(false);
  });
  // Without this the page would scroll under the card. It has to be there before the finger
  // lands: iPhones ignore a listener added during the touch.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (drag && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  // Android's own long press.
  document.addEventListener('contextmenu', (e) => {
    if (press || drag) e.preventDefault();
  });
}
