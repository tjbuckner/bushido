import './screens.css';

/**
 * A tiny console-style menu engine: a stack of screens, one focused item, driven by keyboard,
 * gamepad or mouse. Screens are data (see menus.ts); the look lives entirely in screens.css, so a
 * UI pass restyles it without touching the flow. Each screen renders as
 *   <div class="screen screen-<id>"> header (.title/.subtitle) · .body (custom) · .items · .footer
 */

export interface Item {
  label: string;
  sub?: string;                    // one-line help shown for the focused item
  value?: () => string;            // a choice: shows its current value; left/right change it
  change?: (dir: 1 | -1) => void;
  act?: () => void;                // confirm
  disabled?: boolean;
  tag?: string;                    // a small badge after the label, e.g. BETA for modes still being tested
  section?: string;                // a heading drawn above this item (groups a long list; not focusable)
}

export interface Screen {
  id: string;
  title?: string;
  subtitle?: string;
  /** Big red Japanese word drawn behind the title (the title-screen logo style). */
  jp?: string;
  items?: () => Item[];
  /** Extra content above the items (portraits, a room code, a chat log...). Re-run on refresh(). */
  body?: (root: HTMLElement) => void;
  footer?: string;
  /** Called when the screen is shown; return a cleanup. */
  enter?: () => (() => void) | void;
  /** Back (Esc / ○ / B). Default: pop. Return false to refuse. */
  back?: () => boolean | void;
  /** Up/down replaced (e.g. character select: change colours instead of moving the focus). */
  vertical?: (d: 1 | -1) => void;
  /** Label for a clickable button doing vertical(1) (e.g. 'COLOURS'), so mouse users can reach it. */
  verticalLabel?: string;
  /** Any key/button confirms (title screen). */
  anyKey?: () => void;
  /** Transparent: the game shows through (title over the demo, pause over the fight). */
  overlay?: boolean;
}

export class Screens {
  private stack: { s: Screen; focus: number; cleanup?: () => void }[] = [];
  private registry = new Map<string, Screen>();
  /** Called whenever the screen stack changes (main uses it to show/hide the HUD). */
  onChange: () => void = () => {};

  constructor(private root: HTMLElement) {}

  register(...ss: Screen[]): void { for (const s of ss) this.registry.set(s.id, s); }

  get current(): Screen | null { return this.stack[this.stack.length - 1]?.s ?? null; }
  get open(): boolean { return this.stack.length > 0; }

  /** Show a screen on top of the stack. */
  push(id: string): void {
    const s = this.registry.get(id);
    if (!s) throw new Error(`no screen ${id}`);
    this.stack.push({ s, focus: 0 });
    this.entered();
  }
  /** Replace the whole stack with one screen (e.g. back to the main menu). */
  reset(...ids: string[]): void {
    for (const e of this.stack) e.cleanup?.();
    this.stack = [];
    for (const id of ids) { const s = this.registry.get(id); if (s) this.stack.push({ s, focus: 0 }); }
    if (this.stack.length) this.entered(); else this.render();
  }
  /** Go back one screen. */
  pop(): void {
    this.stack.pop()?.cleanup?.();
    this.render();
  }
  /** Close every screen (the game takes the input). */
  close(): void { this.reset(); }

  private entered(): void {
    const top = this.stack[this.stack.length - 1]!;
    const c = top.s.enter?.();
    if (c) top.cleanup = c;
    this.render();
  }

  private items(): Item[] { return this.current?.items?.() ?? []; }

  /** Move the focus, skipping disabled items. */
  private move(d: number): void {
    const top = this.stack[this.stack.length - 1];
    const items = this.items();
    if (!top || !items.length) return;
    for (let k = 0; k < items.length; k++) {
      top.focus = (top.focus + d + items.length) % items.length;
      if (!items[top.focus]!.disabled) break;
    }
    this.render();
  }

  private confirm(): void {
    const top = this.stack[this.stack.length - 1];
    if (!top) return;
    if (top.s.anyKey) { top.s.anyKey(); return; }
    const it = this.items()[top.focus];
    if (!it || it.disabled) return;
    if (it.act) it.act(); else it.change?.(1);
    this.render();
  }

  private change(d: 1 | -1): void {
    const top = this.stack[this.stack.length - 1];
    const it = top && this.items()[top.focus];
    if (it?.change && !it.disabled) { it.change(d); this.render(); }
  }

  private vert(d: 1 | -1): void {
    const s = this.current;
    if (s?.vertical) { s.vertical(d); this.render(); } else this.move(d);
  }

  back(): void {
    const s = this.current;
    if (!s) return;
    if (s.back) { if (s.back() !== false && this.current === s) this.pop(); }
    else if (this.stack.length > 1) this.pop();
  }

  /** Keyboard. Returns true if the menu used the key. Text inputs keep their keys. */
  key(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (e.target instanceof HTMLInputElement) {
      if (e.key === 'Escape') { (e.target as HTMLInputElement).blur(); return true; }
      return false;
    }
    const s = this.current!;
    if (s.anyKey && !e.repeat) { s.anyKey(); return true; }
    switch (e.code) {
      case 'ArrowUp': case 'KeyW': this.vert(-1); return true;
      case 'ArrowDown': case 'KeyS': this.vert(1); return true;
      case 'ArrowLeft': case 'KeyA': this.change(-1); return true;
      case 'ArrowRight': case 'KeyD': this.change(1); return true;
      case 'Enter': case 'Space': case 'KeyM': if (!e.repeat) this.confirm(); return true;     // M = ✕ (the pad's confirm)
      case 'Escape': case 'Backspace': case 'KeyK': if (!e.repeat) this.back(); return true;   // K = ○ (back)
    }
    return false;
  }

  /** Gamepad, once per frame: `pressed(button)` is true on the frame a button goes down (any pad). */
  pad(pressed: (b: number) => boolean): void {
    if (!this.open) return;
    if (this.current!.anyKey && [0, 1, 2, 3, 9].some(pressed)) { this.current!.anyKey!(); return; }
    if (pressed(12)) this.vert(-1);
    if (pressed(13)) this.vert(1);
    if (pressed(14)) this.change(-1);
    if (pressed(15)) this.change(1);
    if (pressed(0)) this.confirm();
    if (pressed(1)) this.back();
  }

  /** Redraw the current screen (call after outside state changes, e.g. a network message). */
  refresh(): void { this.render(); }

  private render(): void {
    const top = this.stack[this.stack.length - 1];
    this.root.style.display = top ? '' : 'none';
    const old = this.root.querySelector<HTMLElement>(".screen");
    const keepScroll = old?.dataset.id === this.stack[this.stack.length - 1]?.s.id ? old?.scrollTop ?? 0 : 0;
    this.root.replaceChildren();
    this.onChange();
    if (!top) return;
    const s = top.s;
    const el = (tag: string, cls: string, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
    const scr = el('div', `screen screen-${s.id}${s.overlay ? ' overlay' : ''}`);
    if (s.title || s.subtitle) {
      const h = el('div', 'header');
      if (s.jp) h.appendChild(el('div', 'title-jp', s.jp));
      if (s.title) h.appendChild(el('div', 'title', s.title));
      if (s.subtitle) h.appendChild(el('div', 'subtitle', s.subtitle));
      scr.appendChild(h);
    }
    if (s.body) { const b = el('div', 'body'); s.body(b); scr.appendChild(b); }
    const items = this.items();
    if (items.length) {
      if (items[top.focus]?.disabled) top.focus = Math.max(0, items.findIndex((i) => !i.disabled));
      const list = el('div', 'items');
      items.forEach((it, i) => {
        if (it.section) list.appendChild(el('div', 'section', it.section));
        const row = el('div', `item${i === top.focus ? ' focus' : ''}${it.disabled ? ' disabled' : ''}${it.value ? ' choice' : ''}`);
        const lab = el('span', 'label', it.label);
        if (it.tag) lab.appendChild(el('span', 'tag', it.tag));
        row.appendChild(lab);
        if (it.value) {
          const v = el('span', 'value');
          v.append(el('span', 'arrow', '◀'), el('span', 'v', it.value()), el('span', 'arrow', '▶'));
          v.firstChild!.addEventListener('click', (e) => { e.stopPropagation(); top.focus = i; this.change(-1); });
          v.lastChild!.addEventListener('click', (e) => { e.stopPropagation(); top.focus = i; this.change(1); });
          row.appendChild(v);
        }
        row.addEventListener('mouseenter', () => { if (!it.disabled && top.focus !== i) { top.focus = i; this.render(); } });
        row.addEventListener('click', () => { top.focus = i; this.confirm(); });
        list.appendChild(row);
      });
      scr.appendChild(list);
      const help = items[top.focus]?.sub;
      scr.appendChild(el('div', 'help', help ?? ''));
    }
    if (s.anyKey) scr.addEventListener('click', () => s.anyKey!());
    // Footer: the key hints, plus buttons for every action a mouse can't otherwise reach (back,
    // the screen's up/down action). Right-click anywhere also goes back.
    const foot = el('div', 'footer');
    foot.appendChild(el('span', 'hints', s.footer ?? (s.anyKey ? '' : '↑↓ choose · ←→ change · Enter/✕ ok · Esc/○ back')));
    const btn = (label: string, fn: () => void) => { const b = el('button', 'foot-btn', label); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
    const acts = el('span', 'foot-acts');
    if (s.vertical && s.verticalLabel) acts.appendChild(btn(s.verticalLabel, () => { s.vertical!(1); this.render(); }));
    const canBack = !s.anyKey && (!!s.back || this.stack.length > 1);
    if (canBack) acts.appendChild(btn('◀ BACK', () => this.back()));
    if (acts.childNodes.length) foot.appendChild(acts);
    scr.appendChild(foot);
    if (canBack) scr.addEventListener('contextmenu', (e) => { e.preventDefault(); this.back(); });
    scr.dataset.id = s.id;
    this.root.appendChild(scr);
    // Long screens scroll: keep the position across re-renders and the focused row in view.
    scr.scrollTop = keepScroll;
    scr.querySelector('.item.focus')?.scrollIntoView({ block: 'nearest' });
  }
}
