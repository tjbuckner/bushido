/**
 * Online lobby check with two real browsers over PeerJS: host creates a room from the menus, the
 * guest opens the invite link, they chat, the host starts the match.
 *   npx tsx scripts/lobby-chat.ts [url]   (needs the dev server and internet for PeerJS)
 */
import puppeteer from 'puppeteer-core';

const url = process.argv[2] ?? 'http://localhost:5173/';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };
const b = await puppeteer.launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const open = async (u: string, name: string) => {
  const p = await b.newPage(); await p.setViewport({ width: 1000, height: 600 });
  await p.evaluateOnNewDocument((n) => localStorage.setItem('chanbara.name', n), name);
  p.on('console', (m) => { if (process.env.DBG) console.log(name, m.type(), m.text().slice(0, 160)); }); p.on('pageerror', (e) => console.log(name, 'pageerror', (e as Error).message));
  p.on('framenavigated', (f) => { if (process.env.DBG && f === p.mainFrame()) console.log(name, 'navigated', f.url()); });
  await p.goto(u, { waitUntil: 'networkidle0' }); return p;
};
const screenOf = (p: Awaited<ReturnType<typeof open>>) => p.evaluate(() => document.querySelector('#menu .screen')?.className.match(/screen-(\S+)/)?.[1] ?? '(none)');

const host = await open(url, 'Hosty');
await wait(1500);
for (const k of ['Enter', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'Enter']) { await host.keyboard.press(k as never); await wait(150); }   // title > main > ONLINE > CREATE
let code = '';
for (let i = 0; i < 40 && !code; i++) { await wait(250); code = await host.evaluate(() => document.querySelector('.room-code')?.textContent ?? ''); }
check(`host got a room code (${code})`, /^[A-Z]{4}$/.test(code));

const guest = await open(`${url}?room=${code}`, 'Guesty');
let both = false;
for (let i = 0; i < 60 && !both; i++) {
  await wait(250);
  // In the party: two rows in the lobby's player list on both sides.
  both = (await host.evaluate(() => document.querySelectorAll('#menu .players.party .slot').length === 2)) &&
         (await guest.evaluate(() => document.querySelectorAll('#menu .players.party .slot').length === 2));
}
check('both players are in the lobby with chat open', both && (await screenOf(guest)) === 'lobby');

await guest.type('.chat-in', 'yo, ready?'); await guest.keyboard.press('Enter');
await wait(1000);
const hostLog = await host.evaluate(() => document.querySelector('.chat-log')?.textContent ?? '');
check(`host sees the guest's message ("${hostLog}")`, hostLog.includes('Guesty: yo, ready?'));
await host.type('.chat-in', 'go'); await host.keyboard.press('Enter');
await wait(1000);
const guestLog = await guest.evaluate(() => document.querySelector('.chat-log')?.textContent ?? '');
check(`guest sees the reply ("${guestLog}")`, guestLog.includes('Hosty: go'));

// Host starts from the lobby: focus START MATCH and confirm.
await host.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
await host.evaluate(() => { [...document.querySelectorAll<HTMLElement>('#menu .item')].find((e) => e.textContent?.includes('START NEXT MATCH'))?.click(); });
await wait(2500);
check('the match starts for both (menus closed)', (await screenOf(host)) === '(none)' && (await screenOf(guest)) === '(none)');
await b.close();
process.exit(failures ? 1 : 0);
