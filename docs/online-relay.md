# Online relay (TURN) plan

## The problem
Online play is peer-to-peer (WebRTC through PeerJS). PeerJS's free server only introduces the two
browsers; after that they try to talk directly. That works on most home networks, but fails when
either player is behind a strict NAT or firewall: some office networks, mobile hotspots, some
apartment/ISP setups (carrier-grade NAT). The symptom is "Could not reach that room" or a join that
never opens, while the same code works for other people.

The fix is a **TURN relay**: a server both browsers can reach, which forwards the game traffic when a
direct path is impossible. WebRTC picks it automatically, only when direct fails, so players who
connect fine today keep their direct (lowest-ping) connection.

## Do we need it? (measure first)
While connected, run `await __netRoute()` in the browser console (F12): it answers `direct` or
`relay` and logs the ICE candidate type. (It runs on demand only: reading WebRTC stats
automatically mid-match upset frame pacing in the two-browser test.)

Until a relay is configured every working connection is `direct`. If a friend simply can't connect
from where they play, that's the case a relay fixes. Try the same room from a phone hotspot first:
if that works and their office/home network doesn't, it's NAT.

## Recommended setup: Cloudflare Realtime TURN + a tiny Worker
Why Cloudflare: generous free tier for TURN traffic, a global network (low added latency), and a
Worker lets us hand out **short-lived** credentials. The TURN key never goes in this repo, which is
public (anything in the built site is readable by anyone).

How much traffic we'd use: inputs are tiny. Roughly 60 small messages a second each way, about
5-10 KB/s per player, so ~10-20 MB for a 20-minute session even if it were all relayed. Only the
connections that need the relay use it. Check Cloudflare's current pricing page, but a Friday game
night should sit comfortably inside a free allowance.

### Steps (owner, ~15 minutes; needs your Cloudflare account)
1. Cloudflare dashboard → **Realtime** → **TURN Server** → create a TURN key. Note the **Key ID** and
   the **API token** it shows (the token only shows once).
2. Workers & Pages → **Create Worker** (name e.g. `chanbara-ice`), paste the code below, deploy.
3. In the Worker's **Settings → Variables and secrets**, add:
   - `TURN_KEY_ID` (text): the Key ID
   - `TURN_KEY_API_TOKEN` (secret): the API token
   - `ALLOWED_ORIGIN` (text): `https://tjbuckner.github.io` (add `http://localhost:5173` while testing)
4. Open `https://chanbara-ice.<your-subdomain>.workers.dev/` in a browser: it should return JSON with
   `iceServers`.
5. Tell Claude the Worker URL. It goes in the GitHub Actions build as `VITE_ICE_URL` (a repository
   variable, not a secret: the URL is harmless, the key stays in Cloudflare). Locally:
   `$env:VITE_ICE_URL="https://…workers.dev/"; npm run dev`.

### Worker code
```js
// Returns short-lived TURN credentials for the game page. The TURN key stays in Worker secrets.
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = (env.ALLOWED_ORIGIN ?? '').split(',').map((s) => s.trim());
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0], 'Vary': 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...cors, 'Access-Control-Allow-Methods': 'GET' } });
    if (origin && !allowed.includes(origin)) return new Response('forbidden', { status: 403 });
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 4 * 3600 }),   // long enough for a game night
    });
    if (!r.ok) return new Response('turn error', { status: 502, headers: cors });
    const j = await r.json();
    const iceServers = Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers];
    return Response.json({ iceServers }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
  },
};
```
(Check the endpoint against Cloudflare's TURN docs when you set it up; their API path has changed
before. The game only needs the response to contain `iceServers` in the standard WebRTC format.)

## What's already in the game
`src/net/link.ts`:
- `iceConfig()`: if the build has `VITE_ICE_URL`, fetches it (3 s timeout) and passes
  `{ iceServers: [Google STUN, …TURN] }` to PeerJS. Any failure falls back to the defaults, so a
  broken Worker can't stop direct connections working.
- `Link.detectRoute()` / console `__netRoute()`: `direct` / `relay`, read from the selected ICE candidate pair.

## Alternatives
- **metered.ca** (Open Relay / paid TURN): also hands out credentials via an API key; the same
  Worker pattern works (swap the fetch). Their free tier is smaller.
- **Self-hosted coturn** on a small VPS: full control, but a server to patch and pay for. Not worth it
  for a friends' game.
- **Our own signalling** (replacing PeerJS's public server with a Worker + Durable Object): only if
  the PeerJS cloud server becomes unreliable. Separate from TURN; not needed now.

## Test plan once configured
1. `npx tsx scripts/online-e2e.ts` still passes (direct path unchanged).
2. Force the relay to prove it works: in Chrome, `chrome://flags` isn't enough; instead temporarily
   set `iceTransportPolicy: 'relay'` in `iceConfig()` (dev only), join a room, check `__netRoute()` says
   `relay` and the ping is still playable (expect +10-40 ms).
3. Have the friend who couldn't connect try again.
