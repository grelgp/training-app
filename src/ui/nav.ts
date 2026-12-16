// Android back button / gesture: every sheet, hold timer, workout screen and non-Today tab is a
// history entry, so Back closes the sheet or the hold timer, leaves the workout screen (the draft
// stays) or returns to Today, and only quits the app from Today. History entries only carry their
// depth; the layer kinds live here.

export type Layer = 'tab' | 'screen' | 'sheet' | 'hold';

const stack: Layer[] = [];
let pendingPops = 0;
const queued: (() => void)[] = [];

export const layers = (): readonly Layer[] => stack;

function pushEntry(): void {
  const d = stack.length;
  const f = () => history.pushState({ tt: d }, '');
  if (pendingPops) queued.push(f);
  else f();
}

/** Set the layer stack: shorter means history.go(-n); longer means pushState. */
export function navTo(target: readonly Layer[]): void {
  const cur = stack.length;
  if (target.length < cur) {
    stack.splice(target.length);
    target.forEach((l, i) => (stack[i] = l));
    pendingPops++;
    history.go(target.length - cur);
    return;
  }
  for (let i = 0; i < cur; i++) stack[i] = target[i] as Layer;
  for (let i = cur; i < target.length; i++) {
    stack.push(target[i] as Layer);
    pushEntry();
  }
}

/** `onBack` closes one UI layer when the user goes back. */
export function initNav(onBack: (layer: Layer) => void): void {
  history.replaceState({ tt: 0 }, '');
  addEventListener('popstate', (e) => {
    if (pendingPops > 0) {
      // Our own history.go(): the UI is already where it should be.
      pendingPops--;
      if (!pendingPops) queued.splice(0).forEach((f) => f());
      return;
    }
    const s: unknown = e.state;
    const d = s && typeof s === 'object' && typeof (s as { tt?: unknown }).tt === 'number' ? (s as { tt: number }).tt : 0;
    while (stack.length > d) onBack(stack.pop() as Layer);
  });
}
