# RemoteConnect Pro

**Remote Desktop with Integrated Voice Communication** — a complete full-stack web application combining WebRTC screen sharing, a permission-controlled OS Desktop Agent for mouse/keyboard automation, built-in two-way voice calling, encrypted file transfers, and full MySQL 8.0 persistence.

---

## Project Structure

```
RemoteConnect-Pro/
├── frontend/
│   ├── index.html          # Landing page
│   ├── login.html          # Authentication (login)
│   ├── register.html       # Account registration
│   ├── dashboard.html      # Stats, Remote ID, online peers, quick connect
│   ├── remote.html         # WebRTC remote desktop + inline voice & file send
│   ├── voice-call.html     # Dedicated two-way voice calling interface
│   ├── files.html          # Drag-and-drop file transfer & history
│   ├── history.html        # Session & voice call audit logs
│   ├── settings.html       # Profile, security toggles, password update
│   ├── css/
│   │   ├── styles.css      # Dark navy glassmorphism design system
│   │   └── pages.css       # Page-specific responsive layouts
│   ├── js/
│   │   ├── api.js          # REST client (Bearer + cookie auth, XHR upload progress)
│   │   ├── ui.js           # Sidebar, toasts, formatters, incoming call modal
│   │   ├── socket.js       # Singleton Socket.IO signaling client
│   │   ├── webrtc.js       # Screen sharing, DataChannel & WebRTC voice engine
│   │   ├── auth.js
│   │   ├── dashboard.js
│   │   ├── remote.js
│   │   ├── voice-call.js
│   │   ├── files.js
│   │   ├── history.js
│   │   └── settings.js
│   └── assets/
│       ├── logo.svg
│       └── favicon.svg
├── backend/
│   ├── server.js           # Express + Socket.IO + optional HTTPS server
│   ├── config/
│   │   └── database.js     # MySQL2 promise pool
│   ├── models/             # User, Device, Session, Call, File, Activity models
│   ├── controllers/        # REST business logic
│   ├── routes/             # Auth, Devices, Sessions, Calls, Files routes
│   ├── middleware/         # JWT auth, validation, Multer uploads, errors
│   ├── sockets/
│   │   └── signaling.js    # Real-time WebRTC, voice, presence & agent relay
│   ├── uploads/            # Stored uploaded files
│   ├── .env.example
│   └── package.json
├── desktop-agent/
│   ├── src/
│   │   ├── agent.js            # Permission-controlled CLI agent
│   │   ├── inputController.js  # Mouse/keyboard injection (@nut-tree-fork/nut-js)
│   │   └── screenInfo.js       # Host machine metadata
│   ├── .env.example
│   └── package.json
├── database/
│   └── schema.sql          # Full MySQL 8.0 schema (remoteconnect_db)
└── package.json
```

---

## Prerequisites

- **Node.js 18+** (includes `npm`) — download from https://nodejs.org/
- **MySQL Server 8.0** (detected on this machine under `C:\Program Files\MySQL\MySQL Server 8.0\`)

---

## Step-by-Step Setup

### 1. Install MySQL 8.0 (if not already installed)
- Windows: Install **MySQL Server 8.0** + **MySQL Workbench** via the MySQL Installer.
- Make sure the `MySQL80` Windows service is running (`services.msc` or `net start MySQL80`).

### 2. Create `remoteconnect_db` and Import `schema.sql`

Using **MySQL CLI** (PowerShell):
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "SOURCE R:/NexConnect/RemoteConnect-Pro/database/schema.sql;"
```

Or using **MySQL Workbench**:
1. Connect to your local MySQL 8.0 instance.
2. Go to **File → Open SQL Script...** and select `database/schema.sql`.
3. Click the lightning bolt (**Execute**) icon.
4. Refresh Schemas to confirm `remoteconnect_db` contains:
   - `users`
   - `user_sessions` (server-side JWT revocation)
   - `devices`
   - `sessions`
   - `call_logs`
   - `file_transfers`
   - `activity_logs`

### 3. Configure `backend/.env`

Copy `backend/.env.example` to `backend/.env`:
```powershell
Copy-Item backend\.env.example backend\.env
```

Edit `backend/.env` and set your real values:
```env
NODE_ENV=development
PORT=5000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=YOUR_ACTUAL_MYSQL_PASSWORD
DB_NAME=remoteconnect_db
JWT_SECRET=generate_a_long_random_hex_string
```

To generate a secure `JWT_SECRET` in PowerShell with Node.js:
```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 4. Install Dependencies

From the `RemoteConnect-Pro` directory:
```powershell
npm run install:all
```

*(Note: `backend/package.json` uses `bcryptjs` so installation works reliably on Windows without needing C++ build tools. `@nut-tree-fork/nut-js` in `desktop-agent` is an optional dependency for real OS mouse/keyboard control.)*

### 5. Start Backend & Frontend

The Express server serves both the REST API / Socket.IO signaling server and the entire frontend from the same origin:

```powershell
npm start
```
*(Or `npm run dev` for hot-reloading with nodemon.)*

Open in your browser:
- App: http://localhost:5000
- Health Check (verifies MySQL connection): http://localhost:5000/api/health

### 6. Run the Permission-Controlled Desktop Agent (Optional Real OS Control)

Browser screen sharing allows real-time viewing between two computers. For actual OS-level mouse and keyboard control on the **host** computer:

1. Host starts a session on `remote.html` and clicks **Share Screen**.
2. In a terminal on the host computer:
   ```powershell
   # Safe simulation mode (logs events without moving cursor):
   npm run agent:dry -- --session <SESSION_CODE>

   # Live OS mouse/keyboard control (requires @nut-tree-fork/nut-js):
   npm run agent -- --session <SESSION_CODE>
   ```
3. Confirm in the terminal when prompted (`yes`), and toggle **Control: Granted** inside the Remote Desktop UI.
4. Type `lock` in the agent terminal at any time to immediately revoke OS input.

---

## Connecting Two Computers Over the Internet

1. **HTTPS**: Browsers require HTTPS (except `localhost`) for `getDisplayMedia()` (screen sharing) and `getUserMedia()` (microphone). Set `SSL_KEY_PATH` and `SSL_CERT_PATH` in `backend/.env` or terminate TLS via Nginx / Caddy / Cloudflare Tunnel.
2. **TURN Server**: For restrictive corporate/home NATs, configure `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in `backend/.env` (e.g., self-hosted `coturn`).
3. **CORS**: Update `CORS_ORIGIN` in `backend/.env` to your public HTTPS domain.

---

## REST API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/health` | Public | Server & MySQL connectivity check |
| GET | `/api/config/ice` | Public | STUN/TURN configuration for WebRTC |
| POST | `/api/auth/register` | Public | Register account + auto-provision Remote ID |
| POST | `/api/auth/login` | Public | Authenticate & issue JWT + HttpOnly cookie |
| POST | `/api/auth/logout` | Protected | Revoke token in MySQL & set devices offline |
| GET | `/api/auth/profile` | Protected | Fetch profile & recent security activity |
| PUT | `/api/auth/profile` | Protected | Update profile & permission/voice preferences |
| PUT | `/api/auth/password` | Protected | Verify current password & hash new with bcrypt |
| GET | `/api/auth/stats` | Protected | Dashboard statistics & activity feed |
| GET | `/api/devices` | Protected | List own devices & online peer devices |
| POST | `/api/devices` | Protected | Register device with unique Remote ID |
| PUT | `/api/devices/:id` | Protected | Update device status |
| DELETE | `/api/devices/:id` | Protected | Remove registered device |
| POST | `/api/sessions/create` | Protected | Generate unique Session Code |
| POST | `/api/sessions/join` | Protected | Join by Session Code or Remote ID |
| GET | `/api/sessions/history` | Protected | Session history with durations |
| GET | `/api/sessions/:sessionCode` | Protected | Fetch single authorized session |
| POST | `/api/sessions/:sessionCode/respond` | Protected | Host approves/rejects access & control |
| POST | `/api/sessions/:sessionCode/end` | Protected | Gracefully terminate session |
| POST | `/api/calls/start` | Protected | Create call record in MySQL |
| POST | `/api/calls/:id/respond` | Protected | Accept/reject incoming call |
| POST | `/api/calls/end` | Protected | End voice call & record timestamp |
| GET | `/api/calls/history` | Protected | Voice call history |
| POST | `/api/files/upload` | Protected | Upload validated file & log in MySQL |
| GET | `/api/files/history` | Protected | File transfer history |
| GET | `/api/files/:id/download` | Protected | Authorized file download |
| DELETE | `/api/files/:id` | Protected | Delete uploaded file (sender only) |

---

## Security Highlights

- **Password Security**: `bcryptjs` salted hashing (configurable rounds via `BCRYPT_ROUNDS`).
- **Authentication**: JWT Bearer + `HttpOnly` cookie with MySQL-backed revocation on logout (`user_sessions`).
- **Authorization**: Strict ownership checks on devices, sessions, calls, and file downloads/deletes.
- **Rate Limiting**: Brute-force protection on `/api/auth/login` and `/api/auth/register`.
- **Upload Safety**: UUID disk filenames, path-traversal prevention, size limits, and executable extension blocking.
- **Permission Gate**: Remote input relay strictly checks `controlGranted === true` and `room.guestUserId === socket.user.id` before forwarding to the Desktop Agent, which also enforces local confirmation.
- **No Exposed Credentials**: Database and JWT secrets live exclusively in `backend/.env`.
