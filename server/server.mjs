// Tac-Tik game server: rooms by 4-digit code, real players over WebSocket, bots in empty seats.
// The server holds every game and plays referee with the app's own rules (game/engine.mjs):
// each player only ever receives their own cards. Start with:  npm install  then  npm start
import http from 'node:http';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import * as E from './game/engine.mjs';

const PORT = Number(process.env.PORT) || 3000;
const TURN_TIMEOUT = Number(process.env.TURN_TIMEOUT || 60) * 1000; // a player who waits this long gets a bot move
const AWAY_DELAY = 4000;                                            // a player who left: the bot plays after this
const ROOM_IDLE = 15 * 60 * 1000;                                   // a room with nobody connected is closed after this

const rooms = new Map();   // code -> { code, host, G, timer, empty }
const conns = new Set();   // every open connection: { ws, uid, name, code }

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

// ---- what one seat may see: its own cards, the others' counts only
function viewFor(room, seat) {
  const G = room.G;
  return {
    ...G,
    deck: G.deck.length,
    discard: G.discard.length,
    hands: G.hands.map((h, s) => (s === seat ? h : h.map(() => ({ id: -1, v: '?' })))),
    gives: G.gives.map((x, s) => (s === seat ? x : x == null ? null : -1)),
    seats: G.seats.map(st => ({ kind: st.kind, name: st.name || '', online: st.kind !== 'human' || isOnline(st.uid), host: st.uid === room.host })),
  };
}
const isOnline = uid => [...conns].some(c => c.uid === uid && c.ws.readyState === 1);
const seatOfUid = (room, uid) => room.G.seats.findIndex(st => st.uid === uid);
function send(c, msg) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); }
function broadcast(room) {
  room.rev = (room.rev || 0) + 1;
  for (const c of conns) if (c.code === room.code) {
    const seat = seatOfUid(room, c.uid);
    send(c, { t: 'state', code: room.code, seat, host: c.uid === room.host, rev: room.rev, g: viewFor(room, seat) });
  }
  schedule(room);
}
// ---- voice: the server only tells each room who has a voice line open (PeerJS ids);
// the browsers then call each other directly, the sound never goes through the server
function voiceRoster(code) {
  if (!code) return;
  const ids = [...conns].filter(c => c.code === code && c.peer && c.ws.readyState === 1).map(c => c.peer);
  for (const c of conns) if (c.code === code) send(c, { t: 'voice', ids });
}

// ---- bots, players who left, and players who wait too long
function moveTime(G) { // how long the last move's animation takes on the phones
  const L = G.last;
  if (!L || !L.steps) return 0;
  const holes = L.steps.reduce((n, s) => n + Math.max(1, s.path.length), 0);
  return holes * E.tune.animStep * 1000 + (L.steps.some(s => s.eat.length) ? E.tune.flyTime * 1000 : 0);
}
function schedule(room) {
  clearTimeout(room.timer); room.timer = null;
  const G = room.G;
  if (G.phase === 'exchange') {
    const waiting = G.seats.map((st, s) => s).filter(s => G.gives[s] == null);
    if (!waiting.length) return;
    const away = waiting.filter(s => !isOnline(G.seats[s].uid));
    room.timer = setTimeout(() => {
      for (const s of (away.length ? away : waiting)) if (G.phase === 'exchange' && G.gives[s] == null) E.giveCard(G, s, E.botGive(G, s));
      broadcast(room);
    }, away.length ? AWAY_DELAY : TURN_TIMEOUT);
  } else if (G.phase === 'play') {
    const st = G.seats[G.turn];
    const wait = moveTime(G) + (st.kind === 'bot' ? E.tune.botDelay * 1000 : isOnline(st.uid) ? TURN_TIMEOUT : AWAY_DELAY);
    room.timer = setTimeout(() => { if (G.phase === 'play') { E.botAct(G, G.turn); broadcast(room); } }, wait);
  }
}

// ---- rooms
function newCode() { let c; do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(c)); return c; }
function leaveRoom(c) {
  const room = rooms.get(c.code), was = c.code;
  c.code = null;
  voiceRoster(was);
  if (!room) return;
  const s = seatOfUid(room, c.uid);
  if (room.G.phase === 'lobby' && s >= 0) {
    room.G.seats[s] = { kind: 'empty' };
    if (room.host === c.uid) { const next = room.G.seats.find(st => st.kind === 'human'); room.host = next ? next.uid : null; }
  }
  if (!room.host && room.G.phase === 'lobby') { rooms.delete(room.code); log('room', room.code, 'closed'); return; }
  broadcast(room);
}
function freshGame(players, seats) {
  E.setSeed(Date.now() ^ Math.floor(Math.random() * 1e9));
  return E.newGame(seats || E.fill(players, () => ({ kind: 'empty' })), 'online');
}

const handlers = {
  hello(c, m) {
    c.uid = clean(m.uid, 40) || c.uid; c.name = clean(m.name, 16) || 'Joueur';
    for (const room of rooms.values()) { // back after a lost connection: same seat
      const s = seatOfUid(room, c.uid);
      if (s >= 0) { c.code = room.code; room.G.seats[s].name = c.name; broadcast(room); return; }
    }
    send(c, { t: 'hello' });
  },
  name(c, m) {
    c.name = clean(m.name, 16) || 'Joueur';
    const room = rooms.get(c.code); if (!room) return;
    const s = seatOfUid(room, c.uid); if (s >= 0) { room.G.seats[s].name = c.name; broadcast(room); }
  },
  create(c, m) {
    if (c.code) leaveRoom(c);
    const players = [2, 4, 6].includes(m.players) ? m.players : 4;
    const code = newCode(), G = freshGame(players);
    G.seats[0] = { kind: 'human', uid: c.uid, name: c.name };
    const room = { code, host: c.uid, G, timer: null, empty: 0 };
    rooms.set(code, room); c.code = code;
    log('room', code, 'created by', c.name, players + 'p');
    broadcast(room);
  },
  join(c, m) {
    const room = rooms.get(clean(m.code, 4));
    if (!room) return send(c, { t: 'error', k: 'noroom' });
    let s = seatOfUid(room, c.uid);
    if (s < 0) {
      if (room.G.phase !== 'lobby') return send(c, { t: 'error', k: 'started' });
      s = room.G.seats.findIndex(st => st.kind === 'empty');
      if (s < 0) return send(c, { t: 'error', k: 'full' });
      room.G.seats[s] = { kind: 'human', uid: c.uid, name: c.name };
    }
    if (c.code && c.code !== room.code) leaveRoom(c);
    c.code = room.code;
    log(c.name, 'joined', room.code, 'seat', s);
    broadcast(room);
  },
  start(c) {
    const room = rooms.get(c.code);
    if (!room || room.host !== c.uid || room.G.phase !== 'lobby') return;
    room.G.seats = room.G.seats.map(st => (st.kind === 'empty' ? { kind: 'bot' } : st));
    E.startRound(room.G);
    log('room', room.code, 'started');
    broadcast(room);
  },
  give(c, m) {
    const room = rooms.get(c.code); if (!room) return;
    const s = seatOfUid(room, c.uid);
    if (s >= 0 && E.giveCard(room.G, s, m.cid)) broadcast(room);
  },
  move(c, m) {
    const room = rooms.get(c.code); if (!room) return;
    const s = seatOfUid(room, c.uid), mv = m.mv || {};
    const want = { t: mv.t, o: mv.o, k: mv.k, to: mv.to, w: Array.isArray(mv.w) ? mv.w : undefined };
    // the server works the move out again from its own board: only a legal move is played
    const legal = s >= 0 ? E.seatMoves(room.G, s, m.as, room.G.pend ? room.G.pend.rem : 7)
      .find(x => x.o === want.o && x.t === want.t && x.k === want.k && x.to === want.to && (x.w ? E.sameP(x.w, want.w) : !want.w)) : null;
    if (legal && E.playMove(room.G, s, m.cid, m.as, legal)) broadcast(room);
    else send(c, { t: 'error', k: 'illegal' });
  },
  discard(c, m) {
    const room = rooms.get(c.code); if (!room) return;
    const s = seatOfUid(room, c.uid);
    if (s >= 0 && E.discardCard(room.G, s, m.cid)) broadcast(room);
  },
  help(c) { // the computer plays this turn for the player
    const room = rooms.get(c.code); if (!room) return;
    const G = room.G, s = seatOfUid(room, c.uid);
    if (s < 0) return;
    if (G.phase === 'exchange' && G.gives[s] == null) { E.giveCard(G, s, E.botGive(G, s)); broadcast(room); }
    else if (G.phase === 'play' && G.turn === s) { E.botAct(G, s); broadcast(room); }
  },
  again(c) {
    const room = rooms.get(c.code);
    if (!room || room.host !== c.uid || room.G.phase !== 'over') return;
    const seats = room.G.seats.map(st => ({ ...st }));
    room.G = freshGame(seats.length, seats);
    E.startRound(room.G);
    broadcast(room);
  },
  voice(c, m) { c.peer = clean(m.id, 64) || null; voiceRoster(c.code); },
  leave(c) { if (c.code) leaveRoom(c); send(c, { t: 'left' }); },
};

// ---- the HTTP and WebSocket server
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`Tac-Tik server OK · ${rooms.size} room(s) · ${conns.size} player(s) connected\n`);
});
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
wss.on('connection', ws => {
  const c = { ws, uid: 'g' + Math.random().toString(36).slice(2), name: 'Joueur', code: null, alive: true };
  conns.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', data => {
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    const h = m && handlers[m.t];
    if (!h) return;
    try { h(c, m); } catch (e) { log('error in', m.t, e && e.stack); send(c, { t: 'error', k: 'server' }); }
  });
  ws.on('close', () => {
    conns.delete(c);
    if (c.peer) voiceRoster(c.code);
    const room = c.code && rooms.get(c.code);
    if (room) { if (room.G.phase === 'lobby') leaveRoom(c); else broadcast(room); } // a bot covers them until they return
  });
});
setInterval(() => { // drop dead connections, close empty rooms
  for (const c of conns) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; try { c.ws.ping(); } catch (e) {} }
  const now = Date.now();
  for (const room of rooms.values()) {
    const anyone = room.G.seats.some(st => st.kind === 'human' && isOnline(st.uid));
    if (anyone) room.empty = 0; else if (!room.empty) room.empty = now;
    else if (now - room.empty > ROOM_IDLE) { clearTimeout(room.timer); rooms.delete(room.code); log('room', room.code, 'closed (idle)'); }
  }
}, 25000);

server.listen(PORT, () => {
  log(`Tac-Tik server on port ${PORT}`);
  // the addresses phones on the same wifi can reach (the app shows the one it tries)
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal) log(`  phones on the same wifi: ws://${a.address}:${PORT}`);
});
