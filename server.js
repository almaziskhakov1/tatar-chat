// server.js - simple FIFO pairing signaling server using 'ws'
const WebSocket = require('ws');
const PORT = process.env.PORT || 3000;
const wss = new WebSocket.Server({ port: PORT });
console.log('Signaling server starting on port', PORT);

let waiting = null;

function send(ws, obj) {
  try { ws.send(JSON.stringify(obj)); } catch (e) { }
}

wss.on('connection', (ws) => {
  ws.partner = null;
  console.log('client connected');

  // if someone is waiting — pair them
  if (waiting && waiting.readyState === WebSocket.OPEN) {
    ws.partner = waiting;
    waiting.partner = ws;
    send(ws, { type: 'paired', initiator: true });
    send(waiting, { type: 'paired', initiator: false });
    waiting = null;
  } else {
    waiting = ws;
    send(ws, { type: 'waiting' });
  }

  ws.on('message', (msg) => {
    let data;
    try { data = JSON.parse(msg); } catch (e) { return; }

    if (data.type === 'next') {
      // break current partner and requeue
      if (ws.partner && ws.partner.readyState === WebSocket.OPEN) {
        send(ws.partner, { type: 'partner-left' });
        ws.partner.partner = null;
        waiting = ws.partner;
      }
      ws.partner = null;
      // put requester into waiting queue (if not already)
      if (!waiting || waiting === ws) {
        waiting = ws;
        send(ws, { type: 'waiting' });
      } else {
        // pair with another waiting
        const newPartner = waiting;
        waiting = null;
        ws.partner = newPartner;
        newPartner.partner = ws;
        send(ws, { type: 'paired', initiator: true });
        send(newPartner, { type: 'paired', initiator: false });
      }
      return;
    }

    // forward signaling/data messages to partner
    const partner = ws.partner;
    if (partner && partner.readyState === WebSocket.OPEN) {
      send(partner, data);
    }
  });

  ws.on('close', () => {
    console.log('client disconnected');
    if (ws.partner && ws.partner.readyState === WebSocket.OPEN) {
      send(ws.partner, { type: 'partner-left' });
      ws.partner.partner = null;
      waiting = ws.partner;
    } else if (waiting === ws) {
      waiting = null;
    }
  });
});

// simple heartbeat
setInterval(() => {
  wss.clients.forEach(ws => {
    try {
      ws.ping();
    } catch (e) {}
  });
}, 30000);
