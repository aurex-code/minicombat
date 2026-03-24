const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(__dirname, 'public', filePath);
  const ext = path.extname(filePath);
  const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

let rooms = {};

function makeRoomId() {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
}

wss.on('connection', (ws) => {
  ws.playerId = null;
  ws.roomId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'create_room') {
      const roomId = makeRoomId();
      rooms[roomId] = { players: {}, state: null };
      ws.roomId = roomId;
      ws.playerId = 'p1';
      rooms[roomId].players['p1'] = ws;
      ws.send(JSON.stringify({ type: 'room_created', roomId, playerId: 'p1' }));
    }

    else if (msg.type === 'join_room') {
      const roomId = msg.roomId?.toUpperCase();
      if (!rooms[roomId]) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room not found!' }));
        return;
      }
      const room = rooms[roomId];
      if (Object.keys(room.players).length >= 2) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room is full!' }));
        return;
      }
      ws.roomId = roomId;
      ws.playerId = 'p2';
      room.players['p2'] = ws;
      ws.send(JSON.stringify({ type: 'room_joined', roomId, playerId: 'p2' }));
      // Notify p1 that p2 joined
      if (room.players['p1']) {
        room.players['p1'].send(JSON.stringify({ type: 'player_joined', playerId: 'p2' }));
      }
      // Start game
      broadcast(roomId, { type: 'game_start' });
    }

    else if (msg.type === 'player_state') {
      if (!ws.roomId || !rooms[ws.roomId]) return;
      // Forward state to the other player
      const room = rooms[ws.roomId];
      Object.values(room.players).forEach(p => {
        if (p !== ws && p.readyState === WebSocket.OPEN) {
          p.send(JSON.stringify({ type: 'opponent_state', state: msg.state, playerId: ws.playerId }));
        }
      });
    }

    else if (msg.type === 'game_event') {
      if (!ws.roomId || !rooms[ws.roomId]) return;
      broadcast(ws.roomId, { type: 'game_event', event: msg.event, from: ws.playerId });
    }
  });

  ws.on('close', () => {
    if (ws.roomId && rooms[ws.roomId]) {
      delete rooms[ws.roomId].players[ws.playerId];
      broadcast(ws.roomId, { type: 'player_left', playerId: ws.playerId });
      if (Object.keys(rooms[ws.roomId].players).length === 0) {
        delete rooms[ws.roomId];
      }
    }
  });
});

function broadcast(roomId, msg) {
  if (!rooms[roomId]) return;
  const data = JSON.stringify(msg);
  Object.values(rooms[roomId].players).forEach(p => {
    if (p.readyState === WebSocket.OPEN) p.send(data);
  });
}

server.listen(PORT, () => {
  console.log(`Mini Combat server running on port ${PORT}`);
  console.log(`Open: http://localhost:${PORT}`);
});
