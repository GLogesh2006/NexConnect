/**
 * Zero-dependency Node.js fallback for ws://localhost:9001
 * Uses built-in Node http + RFC6455 WebSocket handshake + desktop-agent/src/inputController.js
 */
const http = require('http');
const crypto = require('crypto');
const InputController = require('../desktop-agent/src/inputController');

const PORT = 9001;
const controller = new InputController({ dryRun: false });

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  if (len < 126) {
    return Buffer.concat([Buffer.from([0x81, len]), payload]);
  }
  const hdr = Buffer.alloc(4);
  hdr[0] = 0x81;
  hdr[1] = 126;
  hdr.writeUInt16BE(len, 2);
  return Buffer.concat([hdr, payload]);
}

function decodeFrames(buffer, onMessage) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const opcode = first & 0x0f;
    if (opcode === 0x8) return buffer.length; // close
    const second = buffer[offset + 1];
    const masked = (second & 0x80) !== 0;
    let payloadLen = second & 0x7f;
    let pos = offset + 2;
    if (payloadLen === 126) {
      if (pos + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (payloadLen === 127) {
      break;
    }
    const maskOffset = pos;
    if (masked) pos += 4;
    if (pos + payloadLen > buffer.length) break;
    const data = Buffer.alloc(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      data[i] = masked ? buffer[pos + i] ^ buffer[maskOffset + (i % 4)] : buffer[pos + i];
    }
    if (opcode === 0x1) onMessage(data.toString('utf8'));
    offset = pos + payloadLen;
  }
  return offset;
}

async function start() {
  await controller.init();
  controller.setEnabled(true);

  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('NexConnect Local Agent Running');
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) return socket.destroy();
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    console.log('[NexConnect Agent] Host browser attached on ws://localhost:9001');
    let buf = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const consumed = decodeFrames(buf, (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.type === 'hello') {
            console.log(`[NexConnect Agent] Paired with session ${msg.sessionCode}`);
            socket.write(encodeFrame(JSON.stringify({ type: 'attached', screen: controller.screenSize })));
          } else if (msg.type === 'control') {
            const mappedType =
              msg.action === 'move' ? 'mousemove'
              : msg.action === 'scroll' ? 'wheel'
              : msg.action === 'rightclick' ? 'mousedown'
              : msg.action === 'click' ? 'mousedown'
              : msg.action;
            if (msg.action === 'click' || msg.action === 'rightclick') {
              const btn = msg.action === 'rightclick' ? 2 : (msg.button || 0);
              controller.handleEvent({ ...msg, type: 'mousedown', button: btn });
              controller.handleEvent({ ...msg, type: 'mouseup', button: btn });
            } else {
              controller.handleEvent({ ...msg, type: mappedType });
            }
          } else if (msg.type === 'input' && msg.event) {
            controller.handleEvent(msg.event);
          }
        } catch {
          // ignore malformed
        }
      });
      if (consumed > 0) buf = buf.subarray(consumed);
    });

    socket.on('close', () => {
      controller.releaseAll();
      console.log('[NexConnect Agent] Host browser detached.');
    });
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log('====================================================');
    console.log('  NexConnect Windows Desktop Control Agent (9001)   ');
    console.log('====================================================');
    console.log(`Listening on ws://localhost:${PORT} ...`);
  });
}

start();
