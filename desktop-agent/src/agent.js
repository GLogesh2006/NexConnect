require('dotenv').config();
const readline = require('readline');
const { io } = require('socket.io-client');
const InputController = require('./inputController');
const { getHostInfo } = require('./screenInfo');

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    dryRun: process.env.DRY_RUN === 'true',
    server: process.env.SERVER_URL || 'http://localhost:5000',
    session: process.env.SESSION_CODE || '',
    token: process.env.AGENT_TOKEN || '',
    remoteId: process.env.DEVICE_REMOTE_ID || '',
    email: process.env.AGENT_EMAIL || '',
    password: process.env.AGENT_PASSWORD || ''
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dry-run') parsed.dryRun = true;
    else if (a === '--server' && args[i + 1]) parsed.server = args[++i];
    else if (a === '--session' && args[i + 1]) parsed.session = args[++i];
    else if (a === '--token' && args[i + 1]) parsed.token = args[++i];
    else if (a === '--remote-id' && args[i + 1]) parsed.remoteId = args[++i];
    else if (a === '--email' && args[i + 1]) parsed.email = args[++i];
  }
  return parsed;
}

function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, (ans) => resolve(ans.trim())));
}

async function login(serverUrl, email, password) {
  const res = await fetch(`${serverUrl.replace(/\/$/, '')}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(data.message || 'Authentication failed.');
  }
  return data;
}

async function main() {
  const config = parseArgs();
  const hostInfo = getHostInfo();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log('====================================================');
  console.log('  RemoteConnect Pro — Permission-Controlled Agent   ');
  console.log('====================================================');
  console.log(`Host:     ${hostInfo.hostname} (${hostInfo.platform})`);
  console.log(`Server:   ${config.server}`);
  console.log(`Mode:     ${config.dryRun ? 'DRY-RUN (safe simulation)' : 'LIVE OS CONTROL'}`);
  console.log('----------------------------------------------------');

  const sessionCode = config.session || (await ask(rl, 'Active Session Code (from Remote Page): '));
  let authToken = config.token;

  if (!authToken) {
    const email = config.email || (await ask(rl, 'Account Email: '));
    const password = config.password || (await ask(rl, 'Account Password: '));
    if (!email || !password || !sessionCode) {
      console.error('Session code and token (or email/password) are required.');
      rl.close();
      process.exit(1);
    }
    try {
      const auth = await login(config.server, email, password);
      authToken = auth.token;
      console.log(`Authenticated as ${auth.user.full_name} (${auth.user.email}).`);
    } catch (err) {
      console.error('Login failed:', err.message);
      rl.close();
      process.exit(1);
    }
  } else {
    if (!sessionCode) {
      console.error('Active session code is required.');
      rl.close();
      process.exit(1);
    }
    console.log('Using scoped host session pairing token.');
  }

  const controller = new InputController({ dryRun: config.dryRun });
  await controller.init();

  const socket = io(config.server, {
    auth: { token: authToken },
    transports: ['websocket', 'polling']
  });

  const requireLocalConfirm = process.env.REQUIRE_LOCAL_CONFIRM !== 'false';
  let localApproved = !requireLocalConfirm;

  socket.on('connect', () => {
    console.log('[Agent] Connected to signaling server.');
    if (config.remoteId) {
      socket.emit('device:register', { remoteId: config.remoteId });
    }

    socket.emit('session:join-room', { sessionCode, role: 'agent' }, async (ack) => {
      if (!ack || !ack.ok) {
        console.error('[Agent] Failed to join session:', ack?.message || 'Unknown error');
        socket.disconnect();
        rl.close();
        process.exit(1);
      }

      console.log(`[Agent] Joined session ${ack.sessionCode} as Desktop Agent.`);
      console.log('[Agent] Waiting for remote control permission...');

      if (ack.controlGranted) {
        if (!localApproved) {
          const answer = await ask(rl, 'Host granted control. Allow OS input on THIS computer? (yes/no): ');
          localApproved = answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y';
        }
        controller.setEnabled(localApproved);
      }
    });
  });

  socket.on('agent:control-permission', async ({ controlGranted }) => {
    if (controlGranted) {
      if (!localApproved) {
        const answer = await ask(rl, 'Incoming control permission grant. Allow OS mouse/keyboard input? (yes/no): ');
        localApproved = answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y';
      }
      controller.setEnabled(localApproved);
    } else {
      localApproved = !requireLocalConfirm;
      controller.setEnabled(false);
    }
  });

  socket.on('agent:input', async ({ event }) => {
    if (!controller.enabled) return;
    await controller.handleEvent(event);
  });

  socket.on('session:ended', () => {
    console.log('[Agent] Session ended. Locking control and disconnecting.');
    controller.setEnabled(false);
    socket.disconnect();
    rl.close();
    process.exit(0);
  });

  socket.on('connect_error', (err) => {
    console.error('[Agent] Signaling connection error:', err.message);
  });

  console.log('[Agent] Type "lock" to immediately revoke OS control, or Ctrl+C to quit.');
  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === 'lock' || cmd === 'stop') {
      localApproved = false;
      controller.setEnabled(false);
    } else if (cmd === 'unlock' || cmd === 'allow') {
      localApproved = true;
      controller.setEnabled(true);
    }
  });
}

main().catch((err) => {
  console.error('Fatal agent error:', err);
  process.exit(1);
});
