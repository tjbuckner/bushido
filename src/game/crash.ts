/**
 * Safety net: an uncaught error (most often inside the frame loop, which then stops) shows a panel
 * instead of a silently frozen game. R / click reloads; the error is kept in localStorage
 * (chanbara.lastError) and, with `onCrash`, the caller can save what it can (the replay, logs).
 */
let shown = false;

export function installCrashScreen(opts: { onCrash?: () => void; downloadLogs?: () => void } = {}): void {
  const handle = (err: unknown, where: string) => {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    // Harmless browser noise: layout-observer loops, audio blocked until the first click or cut short,
    // and failed media/network fetches (missing sfx fall back to synthesised sound).
    if (/ResizeObserver loop|NotAllowedError|AbortError|play\(\) request|Failed to fetch|NetworkError|Load failed/.test(msg)) return;
    const stack = err instanceof Error ? err.stack ?? '' : '';
    try { localStorage.setItem('chanbara.lastError', JSON.stringify({ when: new Date().toISOString(), where, msg, stack, url: location.href })); } catch { /* storage */ }
    if (shown) return;
    shown = true;
    try { opts.onCrash?.(); } catch { /* already broken: keep going */ }
    show(msg, opts.downloadLogs);
  };
  window.addEventListener('error', (e) => { if (e.error || e.message) handle(e.error ?? e.message, 'error'); });
  window.addEventListener('unhandledrejection', (e) => handle(e.reason, 'promise'));
}

function show(msg: string, downloadLogs?: () => void): void {
  const el = document.createElement('div');
  el.className = 'crash-screen';
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '40', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: '14px', background: 'rgba(8,6,5,0.88)', color: '#f4ecd8', font: "16px/1.4 'Trebuchet MS', sans-serif", textAlign: 'center', padding: '24px' });
  el.innerHTML = `<div style="font:bold 40px serif;color:#d0101a">壊</div>
    <div style="font-weight:bold;font-size:24px;letter-spacing:2px">SOMETHING BROKE</div>
    <div>Press <b>R</b> or click to reload. Sorry about that.</div>
    <code style="max-width:80vw;color:#a89a80;font-size:12px;word-break:break-word"></code>
    <button class="crash-logs" style="font:inherit;padding:6px 14px;background:#2a221c;color:#f4ecd8;border:1px solid #6a5a44;cursor:pointer">Download logs</button>`;
  el.querySelector('code')!.textContent = msg;
  const btn = el.querySelector<HTMLButtonElement>('.crash-logs')!;
  if (downloadLogs) btn.onclick = (e) => { e.stopPropagation(); downloadLogs(); }; else btn.remove();
  el.onclick = () => location.reload();
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyR') location.reload(); }, true);
  document.body.appendChild(el);
}
