/**
 * Two browser problems that look like "the game is slow" but aren't the game:
 *
 * 1. Graphics acceleration is off: WebGL then runs on the CPU (Microsoft Basic Render Driver on Windows),
 *    and the game crawls at 15-30 fps. A WebGL2 context that refuses a "major performance caveat" fails
 *    exactly then. This gets a proper popup with the steps for the player's browser.
 * 2. The window isn't the active one: Chromium browsers on Windows 11 drop an inactive window into
 *    efficiency mode and the game falls to 5-20 fps. A small banner, only while it's actually slow.
 *
 * Browser settings pages (chrome://, brave://, about:) can't be linked to from a web page, so the popup
 * shows the address with a Copy button.
 */

export function softwareRendering(): boolean {
  try { return !document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); } catch { return false; }
}

interface Fix { browser: string; address: string; steps: string[] }

function fixFor(): Fix {
  const ua = navigator.userAgent;
  const chromium = (browser: string, scheme: string, label = 'Use graphics acceleration when available'): Fix => ({
    browser, address: `${scheme}://settings/system`,
    steps: [`Paste this into the address bar:`, `Turn on “${label}”.`, `Click Relaunch (or restart ${browser}).`],
  });
  if ('brave' in navigator) return chromium('Brave', 'brave');
  if (/Edg\//.test(ua)) return chromium('Edge', 'edge');
  if (/OPR\/|Opera/.test(ua)) return chromium('Opera', 'opera', 'Use hardware acceleration when available');
  if (/Vivaldi/.test(ua)) return chromium('Vivaldi', 'vivaldi');
  if (/Firefox\//.test(ua)) return {
    browser: 'Firefox', address: 'about:preferences#general',
    steps: ['Paste this into the address bar:', 'Under Performance, untick “Use recommended performance settings”.',
      'Tick “Use hardware acceleration when available”, then restart Firefox.'],
  };
  if (/Chrome\//.test(ua)) return chromium('Chrome', 'chrome');
  return { browser: 'your browser', address: '', steps: ['Open your browser’s settings and turn on graphics (hardware) acceleration, then restart it.'] };
}

const SKIP_KEY = 'chanbara.gpuwarn.skip';
const CSS = `
.pw-back{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:#000a;font:15px/1.45 system-ui,sans-serif;color:#eee}
.pw-card{max-width:min(92vw,520px);padding:20px 24px;background:#111;border:2px solid #c22;box-shadow:0 0 0 4px #000}
.pw-card h2{margin:0 0 8px;font-size:20px;color:#f33;letter-spacing:.04em}
.pw-card ol{margin:10px 0 12px;padding-left:22px}.pw-card li{margin:4px 0}
.pw-addr{display:flex;gap:8px;margin:6px 0}.pw-addr code{flex:1;padding:6px 8px;background:#000;border:1px solid #444;user-select:all;font:14px ui-monospace,monospace}
.pw-card button{font:inherit;padding:6px 12px;background:#222;color:#eee;border:1px solid #666;cursor:pointer}.pw-card button:hover{border-color:#f33}
.pw-row{display:flex;gap:10px;justify-content:flex-end;margin-top:14px;align-items:center}.pw-row label{margin-right:auto;font-size:13px;color:#aaa}
.pw-focus{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9999;padding:6px 14px;background:#000d;color:#fff;
  border:1px solid #c22;font:13px/1.3 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
`;

export function installPerfWarnings(): void {
  const force = new URLSearchParams(location.search).get('gpuwarn') === '1';   // dev: preview the popup
  if (navigator.webdriver && !force) return;   // test browsers: headless windows never have focus and often no GPU
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  if (force || (softwareRendering() && !localStorage.getItem(SKIP_KEY))) showGpuPopup();
  watchFocus();
}

function showGpuPopup(): void {
  const fix = fixFor();
  const back = document.createElement('div'); back.className = 'pw-back';
  const card = document.createElement('div'); card.className = 'pw-card'; back.appendChild(card);
  const h = document.createElement('h2'); h.textContent = 'Graphics acceleration is off'; card.appendChild(h);
  const p = document.createElement('p'); p.style.margin = '0';
  p.textContent = `${fix.browser === 'your browser' ? 'Your browser' : fix.browser} is drawing the game without your graphics card, so it will run slowly (about 15–30 fps instead of 60). To fix it:`;
  card.appendChild(p);
  const ol = document.createElement('ol'); card.appendChild(ol);
  fix.steps.forEach((s, i) => {
    const li = document.createElement('li'); li.textContent = s; ol.appendChild(li);
    if (i === 0 && fix.address) {
      const row = document.createElement('div'); row.className = 'pw-addr';
      const code = document.createElement('code'); code.textContent = fix.address;
      const copy = document.createElement('button'); copy.textContent = 'Copy';
      copy.onclick = () => { void navigator.clipboard?.writeText(fix.address).then(() => { copy.textContent = 'Copied'; }); };
      row.append(code, copy); li.appendChild(row);
    }
  });
  const row = document.createElement('div'); row.className = 'pw-row';
  const skip = document.createElement('label'); const box = document.createElement('input'); box.type = 'checkbox';
  skip.append(box, ' Don’t show this again');
  const ok = document.createElement('button'); ok.textContent = 'Play anyway';
  const close = () => { if (box.checked) localStorage.setItem(SKIP_KEY, '1'); back.remove(); removeEventListener('keydown', key, true); };
  // Swallow keys while it's open (the menus listen on window), Enter/Escape close it.
  const key = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); close(); } };
  addEventListener('keydown', key, true);
  ok.onclick = close;
  row.append(skip, ok); card.appendChild(row);
  document.body.appendChild(back);
  ok.focus();
}

/** The inactive-window banner: only while the window is unfocused AND the frame rate has actually dropped. */
function watchFocus(): void {
  const el = document.createElement('div'); el.className = 'pw-focus';
  el.textContent = 'Game window not active: your browser is slowing it down. Click the game to play at full speed.';
  let frames = 0, last = performance.now(), slow = 0, shown = false;
  const tick = (now: number) => {
    frames++;
    if (now - last >= 1000) {
      const fps = frames * 1000 / (now - last); frames = 0; last = now;
      const unfocused = !document.hasFocus() && !document.hidden;
      slow = unfocused && fps < 45 ? slow + 1 : 0;
      const want = slow >= 2;
      if (want !== shown) { shown = want; if (want) document.body.appendChild(el); else el.remove(); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  addEventListener('focus', () => { slow = 0; if (shown) { shown = false; el.remove(); } });
}
