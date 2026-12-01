// Ular Tangga 3D — server Node.js murni (tanpa dependensi eksternal)
// Menjalankan: API room online (state in-memory) + menyajikan file statis dari /public
// Jalankan: node server.js   (PORT dari env, default 5176)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 5176;
const PUBLIC_DIR = path.join(__dirname, 'public');
const ROOM_TTL_MS = 30 * 60 * 1000; // room tak aktif > 30 menit dihapus

// ---------- Peta ular & tangga (petak 1..100) ----------
const LADDERS = { 2: 38, 4: 14, 9: 31, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 80: 100 };
const SNAKES = { 16: 6, 47: 26, 49: 11, 56: 53, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 99: 78 };

// Pemain online selalu 2 orang: tuan rumah = Merah, tamu = Biru
const PLAYER_DEFS = [
  { name: 'Merah', color: '#e53935' },
  { name: 'Biru', color: '#1e88e5' },
];

// ---------- State room (in-memory) ----------
const rooms = new Map(); // code -> room

function newCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += chars[crypto.randomInt(chars.length)];
  } while (rooms.has(code));
  return code;
}

function newToken() {
  return crypto.randomBytes(18).toString('hex');
}

function makeRoom(hostToken) {
  const code = newCode();
  const room = {
    code,
    status: 'waiting', // waiting | playing | finished
    players: [
      { ...PLAYER_DEFS[0], token: hostToken, pos: 0, connected: true },
      null, // kursi tamu
    ],
    turn: 0, // index pemain yang sedang giliran
    lastDice: null,
    lastMove: null, // { player, dice, from, to, via, bounced, extraTurn }
    winner: null, // index pemain pemenang
    winReason: null,
    rematchVotes: [false, false],
    log: ['Room dibuat. Menunggu pemain kedua…'],
    createdAt: Date.now(),
    lastActivity: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function publicState(room, forToken) {
  const youIndex = room.players.findIndex((p) => p && p.token === forToken);
  return {
    code: room.code,
    status: room.status,
    players: room.players.map((p) =>
      p ? { name: p.name, color: p.color, pos: p.pos, connected: p.connected } : null
    ),
    turn: room.turn,
    lastDice: room.lastDice,
    lastMove: room.lastMove,
    winner: room.winner,
    winReason: room.winReason,
    rematchVotes: room.rematchVotes,
    log: room.log.slice(-8),
    youIndex,
  };
}

function pushLog(room, msg) {
  room.log.push(msg);
  if (room.log.length > 40) room.log.splice(0, room.log.length - 40);
}

// Terapkan satu lemparan dadu yang SUDAH diacak server. Mengembalikan rincian langkah.
function applyRoll(room, playerIdx) {
  const dice = crypto.randomInt(1, 7);
  const p = room.players[playerIdx];
  const from = p.pos;
  let to = from + dice;
  let bounced = false;
  if (to > 100) {
    to = 100 - (to - 100); // kelebihan memantul balik
    bounced = true;
  }
  let via = null;
  if (LADDERS[to]) {
    via = { type: 'ladder', from: to, to: LADDERS[to] };
    to = LADDERS[to];
  } else if (SNAKES[to]) {
    via = { type: 'snake', from: to, to: SNAKES[to] };
    to = SNAKES[to];
  }
  p.pos = to;
  const extraTurn = dice === 6 && to !== 100;
  room.lastDice = dice;
  room.lastMove = { player: playerIdx, dice, from, to, via, bounced, extraTurn };

  let msg = `${p.name} melempar ${dice}: petak ${from} → ${to}`;
  if (bounced) msg += ' (memantul dari 100)';
  if (via && via.type === 'ladder') msg += ` — naik tangga ${via.from} → ${via.to}!`;
  if (via && via.type === 'snake') msg += ` — kena ular! meluncur ${via.from} → ${via.to}`;
  if (extraTurn) msg += ' — dapat 6, lempar lagi!';
  pushLog(room, msg);

  if (to === 100) {
    room.status = 'finished';
    room.winner = playerIdx;
    room.winReason = 'finish';
    pushLog(room, `🏆 ${p.name} menang! Mendarat pas di petak 100.`);
  } else if (!extraTurn) {
    room.turn = 1 - playerIdx;
  }
  room.lastActivity = Date.now();
  return room.lastMove;
}

function resetRoomForRematch(room) {
  room.players.forEach((p) => {
    if (p) p.pos = 0;
  });
  room.turn = 0;
  room.status = 'playing';
  room.lastDice = null;
  room.lastMove = null;
  room.winner = null;
  room.winReason = null;
  room.rematchVotes = [false, false];
  room.log = ['Main ulang! Posisi direset, Merah jalan duluan.'];
  room.lastActivity = Date.now();
}

// ---------- Pembersihan room kadaluarsa ----------
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.lastActivity > ROOM_TTL_MS) rooms.delete(code);
  }
}, 60 * 1000).unref();

// ---------- HTTP helpers ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) reject(new Error('Body terlalu besar'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error('JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function getRoomAndPlayer(req, body) {
  const code = String(body.code || '').toUpperCase().trim();
  const token = String(body.token || '');
  const room = rooms.get(code);
  if (!room) return { error: 'Kode room tidak dikenal. Cek lagi kodenya ya.' };
  const idx = room.players.findIndex((p) => p && p.token === token);
  if (idx === -1) return { error: 'Token pemain tidak cocok untuk room ini.' };
  return { room, idx };
}

// ---------- API ----------
async function handleApi(req, res, url) {
  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  // Buat room baru
  if (req.method === 'POST' && url.pathname === '/api/rooms') {
    const token = newToken();
    const room = makeRoom(token);
    return sendJson(res, 201, {
      ok: true,
      code: room.code,
      token,
      playerIndex: 0,
      state: publicState(room, token),
    });
  }

  // Gabung room
  if (req.method === 'POST' && url.pathname === '/api/rooms/join') {
    const code = String(body.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { ok: false, error: 'Kode room tidak dikenal. Cek lagi kodenya ya.' });
    // Reconnect: token lama yang sudah duduk di room ini
    if (body.token) {
      const idx = room.players.findIndex((p) => p && p.token === body.token);
      if (idx !== -1) {
        room.players[idx].connected = true;
        room.lastActivity = Date.now();
        return sendJson(res, 200, { ok: true, code, token: body.token, playerIndex: idx, state: publicState(room, body.token) });
      }
    }
    if (room.players[1]) {
      return sendJson(res, 409, { ok: false, error: 'Room ini sudah penuh (2 pemain).' });
    }
    const token = newToken();
    room.players[1] = { ...PLAYER_DEFS[1], token, pos: 0, connected: true };
    room.status = 'playing';
    room.lastActivity = Date.now();
    pushLog(room, 'Biru bergabung. Permainan dimulai! Merah jalan duluan.');
    return sendJson(res, 200, { ok: true, code, token, playerIndex: 1, state: publicState(room, token) });
  }

  // Ambil state (polling)
  if (req.method === 'GET' && url.pathname === '/api/rooms/state') {
    const code = String(url.searchParams.get('code') || '').toUpperCase().trim();
    const token = String(url.searchParams.get('token') || '');
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { ok: false, error: 'Room tidak ditemukan (mungkin sudah kadaluarsa).' });
    return sendJson(res, 200, { ok: true, state: publicState(room, token) });
  }

  // Aksi-aksi dalam room: roll / resign / rematch / leave
  const actionMatch = url.pathname.match(/^\/api\/rooms\/(roll|resign|rematch|leave)$/);
  if (req.method === 'POST' && actionMatch) {
    const action = actionMatch[1];
    const found = getRoomAndPlayer(req, body);
    if (found.error) return sendJson(res, 403, { ok: false, error: found.error });
    const { room, idx } = found;
    room.lastActivity = Date.now();

    if (action === 'roll') {
      if (room.status === 'waiting') return sendJson(res, 409, { ok: false, error: 'Masih menunggu pemain kedua bergabung.' });
      if (room.status === 'finished') return sendJson(res, 409, { ok: false, error: 'Permainan sudah selesai.' });
      if (room.turn !== idx) return sendJson(res, 403, { ok: false, error: 'Belum giliranmu. Tunggu lawan selesai melempar.' });
      const move = applyRoll(room, idx);
      return sendJson(res, 200, { ok: true, move, state: publicState(room, room.players[idx].token) });
    }

    if (action === 'resign') {
      if (room.status !== 'playing') return sendJson(res, 409, { ok: false, error: 'Tidak ada permainan yang sedang berjalan.' });
      const other = 1 - idx;
      room.status = 'finished';
      room.winner = other;
      room.winReason = 'resign';
      pushLog(room, `${room.players[idx].name} menyerah. ${room.players[other].name} menang!`);
      return sendJson(res, 200, { ok: true, state: publicState(room, room.players[idx].token) });
    }

    if (action === 'rematch') {
      if (room.status !== 'finished') return sendJson(res, 409, { ok: false, error: 'Main ulang hanya bisa setelah permainan selesai.' });
      room.rematchVotes[idx] = true;
      pushLog(room, `${room.players[idx].name} setuju main ulang.`);
      const both = room.rematchVotes[0] && room.rematchVotes[1];
      if (both) resetRoomForRematch(room);
      return sendJson(res, 200, { ok: true, rematchStarted: both, state: publicState(room, room.players[idx].token) });
    }

    if (action === 'leave') {
      const name = room.players[idx].name;
      room.players[idx] = null;
      if (!room.players[0] && !room.players[1]) {
        rooms.delete(room.code);
        return sendJson(res, 200, { ok: true, roomDeleted: true });
      }
      if (room.status === 'playing') {
        const other = 1 - idx;
        if (room.players[other]) {
          room.status = 'finished';
          room.winner = other;
          room.winReason = 'leave';
          pushLog(room, `${name} keluar room. ${room.players[other].name} menang.`);
        }
      }
      return sendJson(res, 200, { ok: true, roomDeleted: false });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Endpoint tidak ditemukan.' });
}

// ---------- File statis ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
  filePath = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Tidak ditemukan');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => sendJson(res, 500, { ok: false, error: 'Server error: ' + e.message }));
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, () => {
  console.log(`Ular Tangga 3D jalan di http://localhost:${PORT}`);
});
