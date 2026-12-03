'use strict';
// LEGLESS multiplayer server. Zero dependencies: run with `node server.js`
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { MAPS, COSMETICS } = require('./maps.js');

const PORT = +process.env.PORT || 8080;
const MAX_PLAYERS = 20;                                   // lobby cap
const MIN_PLAYERS = +process.env.MIN_PLAYERS || 2;
const VOTE_MS = +process.env.VOTE_MS || 20000;            // vote window, starts at the first vote
const ROUND_MS = 150000, HEADSTART_MS = 8000, ENDED_MS = 8000;
const MONSTERS = { stalker: { reach: 1.3 }, howler: { reach: 1.5 }, crawler: { reach: 1.1 }, behemoth: { reach: 2.2 } };
const SLOTS = ['hat', 'skin', 'glasses'];

// ---------- static files ----------
const FILES = { '/index.html': 'text/html', '/game.js': 'text/javascript', '/maps.js': 'text/javascript', '/rip.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/') u = '/index.html';
  if (!FILES[u]) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, u), (e, d) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': FILES[u] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});

// ---------- minimal WebSocket (RFC 6455) ----------
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const c = { socket, buf: Buffer.alloc(0), player: null };
  socket.on('data', d => { c.buf = Buffer.concat([c.buf, d]); parse(c); });
  socket.on('close', () => leave(c));
  socket.on('error', () => socket.destroy());
});

function send(c, obj) {
  if (c.socket.destroyed) return;
  const p = Buffer.from(JSON.stringify(obj));
  let h;
  if (p.length < 126) h = Buffer.from([0x81, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  c.socket.write(Buffer.concat([h, p]));
}

function parse(c) {
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const op = b[0] & 15, masked = (b[1] & 128) !== 0;
    let len = b[1] & 127, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 65536) { c.socket.destroy(); return; }
    const need = off + (masked ? 4 : 0) + len;
    if (b.length < need) return;
    const payload = Buffer.from(b.subarray(off + (masked ? 4 : 0), need));
    if (masked) { const m = b.subarray(off, off + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
    c.buf = b.subarray(need);
    if (op === 8) { c.socket.end(); return; }
    if (op === 9) { const pl = payload.subarray(0, 125); c.socket.write(Buffer.concat([Buffer.from([0x8A, pl.length]), pl])); }
    if (op === 1) { try { handle(c, JSON.parse(payload.toString())); } catch (e) { /* ignore bad msg */ } }
  }
}

// ---------- rooms ----------
const rooms = new Map();
let nextId = 1;
const randCode = () => { let s; do { s = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (rooms.has(s)); return s; };

function newRoom(code, priv) {
  const room = { code, private: !!priv, players: new Map(), phase: 'lobby', tEnd: 0, hsEnd: 0, monsterId: 0, map: '', votes: new Map(), timer: null };
  room.timer = setInterval(() => tick(room), 50);
  rooms.set(code, room);
  return room;
}
function broadcast(room, obj) { for (const p of room.players.values()) send(p.c, obj); }
function nums(a, n) {
  if (!Array.isArray(a) || a.length < n) return null;
  const o = [];
  for (let i = 0; i < n; i++) { const v = +a[i]; if (!isFinite(v)) return null; o.push(Math.max(-200, Math.min(200, v))); }
  return o;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const cosOk = (slot, id) => id === '' || (COSMETICS[slot] || []).some(c => c.id === id);
function setCos(p, m) {
  p.cos = SLOTS.map((s, i) => (typeof m[s] === 'string' && cosOk(s, m[s])) ? m[s] : p.cos[i]);
}

function handle(c, m) {
  if (m.t === 'join' && !c.player) {
    const code = String(m.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    let room;
    if (code) room = rooms.get(code) || newRoom(code, true);
    else room = [...rooms.values()].find(r => !r.private && r.players.size < MAX_PLAYERS) || newRoom(randCode(), false);
    if (room.players.size >= MAX_PLAYERS) { send(c, { t: 'full', max: MAX_PLAYERS }); return; }
    const inRound = room.phase === 'playing';
    const p = {
      c, id: nextId++, room,
      name: String(m.name || 'Ape').replace(/[^\w \-]/g, '').slice(0, 14) || 'Ape',
      pos: [0, 0.5, 0], q: [0, 0, 0, 1], hands: [[0, 0, 0], [0, 0, 0]],
      role: inRound ? 'spectator' : 'monkey', startRole: inRound ? 'spectator' : 'monkey',
      alive: true, want: false, monster: MONSTERS[m.monster] ? m.monster : 'stalker', mt: 'stalker', caught: 0, cos: ['', '', '']
    };
    setCos(p, m);
    c.player = p;
    room.players.set(p.id, p);
    send(c, { t: 'joined', id: p.id, room: room.code, max: MAX_PLAYERS });
    if (inRound) send(c, { t: 'start', map: room.map, monsterId: room.monsterId, spawns: {}, hs: 0 });
    return;
  }
  const p = c.player;
  if (!p) return;
  const room = p.room;
  if (m.t === 's') {
    p.pos = nums(m.p, 3) || p.pos;
    p.q = nums(m.q, 4) || p.q;
    if (Array.isArray(m.h)) p.hands = [nums(m.h[0], 3) || p.hands[0], nums(m.h[1], 3) || p.hands[1]];
  } else if (m.t === 'want') p.want = !!m.v;
  else if (m.t === 'monster') { if (MONSTERS[m.v]) p.monster = m.v; }
  else if (m.t === 'cos') setCos(p, m);
  else if (m.t === 'vote') {
    if (!MAPS[m.map]) return;
    if (room.phase === 'lobby') { room.phase = 'voting'; room.tEnd = Date.now() + VOTE_MS; room.votes.clear(); }  // first vote starts the timer
    if (room.phase === 'voting') room.votes.set(p.id, m.map);
  }
}

function leave(c) {
  const p = c.player;
  if (!p) return;
  c.player = null;
  const room = p.room;
  room.players.delete(p.id);
  room.votes.delete(p.id);
  broadcast(room, { t: 'left', id: p.id });
  if (room.players.size === 0) { clearInterval(room.timer); rooms.delete(room.code); }
}

function voteCounts(room) {
  const counts = { school: 0, backrooms: 0, forest: 0 };
  for (const [id, mp] of room.votes) if (room.players.has(id)) counts[mp]++;
  return counts;
}

function startRound(room, mapKey) {
  const map = MAPS[mapKey];
  const ps = [...room.players.values()];
  const wanting = ps.filter(p => p.want);
  const pool = wanting.length ? wanting : ps;
  const mon = pool[Math.floor(Math.random() * pool.length)];
  const spawns = {};
  const far = map.spawns.filter(s => Math.hypot(s[0] - map.monster[0], s[1] - map.monster[1]) >= 20)
    .sort(() => Math.random() - 0.5);
  let k = 0;
  for (const p of ps) {
    p.role = p === mon ? 'monster' : 'monkey'; p.startRole = p.role;
    p.alive = true; p.caught = 0; p.mt = p.monster;
    if (p === mon) spawns[p.id] = map.monster.slice();
    else {
      const s = far[k % far.length], j = k >= far.length ? 1.2 : 0;
      spawns[p.id] = [s[0] + (Math.random() - 0.5) * j, s[1] + (Math.random() - 0.5) * j]; k++;
    }
  }
  room.monsterId = mon.id; room.map = mapKey;
  const now = Date.now();
  room.phase = 'playing'; room.tEnd = now + ROUND_MS; room.hsEnd = now + HEADSTART_MS;
  room.votes.clear();
  broadcast(room, { t: 'start', map: mapKey, monsterId: mon.id, spawns, hs: HEADSTART_MS / 1000 });
}

function endRound(room, winner) {
  if (room.phase !== 'playing') return;
  const stats = {};
  for (const p of room.players.values()) stats[p.id] = { role: p.startRole, caught: p.caught, alive: p.alive };
  room.phase = 'ended'; room.tEnd = Date.now() + ENDED_MS;
  broadcast(room, { t: 'end', winner, stats });
}

function tick(room) {
  const now = Date.now();
  const ps = [...room.players.values()];
  if (room.phase === 'lobby') {
    for (const p of ps) { p.role = 'monkey'; p.alive = true; }
  } else if (room.phase === 'voting') {
    for (const p of ps) { p.role = 'monkey'; p.alive = true; }
    if (now >= room.tEnd) {
      const counts = voteCounts(room);
      const best = Math.max(...Object.values(counts));
      if (ps.length < MIN_PLAYERS || best === 0) {
        room.phase = 'lobby'; room.votes.clear();
        broadcast(room, { t: 'novote', need: MIN_PLAYERS });
      } else {
        const tied = Object.keys(counts).filter(k => counts[k] === best);
        startRound(room, tied[Math.floor(Math.random() * tied.length)]);
      }
    }
  } else if (room.phase === 'playing') {
    const mon = room.players.get(room.monsterId);
    if (!mon || ps.length < MIN_PLAYERS) endRound(room, 'monkeys');
    else {
      if (now >= room.hsEnd) {
        const reach = MONSTERS[mon.mt].reach;
        for (const m of ps) {
          if (m.role !== 'monkey' || !m.alive) continue;
          const d = Math.min(dist(mon.pos, m.pos), dist(mon.hands[0], m.pos), dist(mon.hands[1], m.pos));
          if (d < reach) {
            m.alive = false; m.role = 'spectator'; mon.caught++;
            broadcast(room, { t: 'caught', id: m.id, by: mon.id });
          }
        }
      }
      if (!ps.some(p => p.role === 'monkey' && p.alive)) endRound(room, 'monster');
      else if (now >= room.tEnd) endRound(room, 'monkeys');
    }
  } else if (room.phase === 'ended') {
    if (now >= room.tEnd) { room.phase = 'lobby'; room.map = ''; room.votes.clear(); }
  }

  const r2 = v => v.map(x => Math.round(x * 100) / 100);
  const live = room.phase === 'playing' || room.phase === 'ended';
  broadcast(room, {
    t: 'snap', phase: room.phase, n: ps.length, map: room.map,
    tl: (room.phase === 'lobby') ? 0 : Math.max(0, (room.tEnd - now) / 1000),
    hs: room.phase === 'playing' ? Math.max(0, (room.hsEnd - now) / 1000) : 0,
    v: voteCounts(room),
    ps: ps.map(p => [p.id, p.name, p.role, live ? p.mt : p.monster, p.alive ? 1 : 0, r2(p.pos), r2(p.q), [r2(p.hands[0]), r2(p.hands[1])], p.cos])
  });
}

server.listen(PORT, () => console.log('LEGLESS server on http://localhost:' + PORT + '  (max ' + MAX_PLAYERS + ' players per lobby)'));
