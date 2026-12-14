'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const QRCode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  delay,
} = require('@whiskeysockets/baileys');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const SESSIONS_DIR = path.join(__dirname, 'temp_sessions');
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });

function cleanupSession(dirPath) {
  try { if (fs.existsSync(dirPath)) fs.rmSync(dirPath, { recursive: true, force: true }); } catch (_) {}
}

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>☭ RFK BOT ☭ - Session Generator</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>body { font-family: 'Inter', sans-serif; }</style>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex items-center justify-center p-4">
  <div class="w-full max-w-md bg-slate-900 border border-red-900/40 rounded-2xl shadow-2xl p-6 sm:p-8">
    <div class="text-center mb-6">
      <div class="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-red-600/20 border border-red-500/40 text-red-500 text-3xl mb-3">☭</div>
      <h1 class="text-2xl font-extrabold tracking-tight text-white">☭ RFK BOT ☭</h1>
      <p class="text-sm text-slate-400 mt-1">RFK~ Session ID Generator</p>
    </div>

    <div class="grid grid-cols-2 gap-2 bg-slate-800/80 p-1 rounded-xl mb-6">
      <button id="tabPair" onclick="switchMode('pair')" class="py-2.5 text-sm font-semibold rounded-lg bg-red-600 text-white transition">Pairing Code</button>
      <button id="tabQr" onclick="switchMode('qr')" class="py-2.5 text-sm font-semibold rounded-lg text-slate-300 hover:text-white transition">QR Code</button>
    </div>

    <div id="pairSection">
      <label class="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">WhatsApp Number (With Country Code)</label>
      <input id="phoneInput" type="tel" placeholder="e.g. 919876543210" class="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-red-500 mb-4" />
      <button onclick="requestPairing()" class="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 font-bold text-white shadow-lg shadow-red-600/20 transition">Get Pairing Code</button>
    </div>

    <div id="qrSection" class="hidden text-center">
      <button onclick="requestQR()" class="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 font-bold text-white shadow-lg shadow-red-600/20 transition mb-4">Generate QR Code</button>
      <div id="qrContainer" class="hidden flex flex-col items-center justify-center bg-white p-4 rounded-xl mx-auto w-56 h-56">
        <img id="qrImage" src="" alt="Scan QR Code" class="w-full h-full object-contain" />
      </div>
    </div>

    <div id="statusBox" class="hidden mt-6 p-4 rounded-xl bg-slate-800/90 border border-slate-700 text-center">
      <p id="statusText" class="text-sm text-slate-300"></p>
      <div id="codeDisplay" class="hidden mt-3">
        <div class="text-2xl font-mono font-extrabold tracking-widest text-red-400 bg-slate-950 py-3 px-4 rounded-xl border border-red-500/30 select-all" id="pairingCodeVal"></div>
        <button onclick="copyText('pairingCodeVal')" class="mt-2 text-xs font-semibold text-slate-400 hover:text-white underline">Copy Pairing Code</button>
      </div>
      <div id="sessionDisplay" class="hidden mt-3 text-left">
        <label class="block text-xs font-semibold text-emerald-400 mb-1">✅ RFK SESSION_ID Generated:</label>
        <textarea id="sessionVal" readonly rows="4" class="w-full p-2.5 text-xs font-mono bg-slate-950 text-emerald-300 rounded-xl border border-emerald-500/40 focus:outline-none"></textarea>
        <button onclick="copyText('sessionVal')" class="mt-2 w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white transition">Copy Session ID</button>
      </div>
    </div>

    <div class="mt-6 pt-4 border-t border-slate-800 text-center text-xs text-slate-500">
      Powered by <span class="text-slate-300 font-semibold">RFK MODS</span> • ☭ RFK BOT ☭
    </div>
  </div>

  <script>
    let pollTimer = null;
    function switchMode(mode) {
      if (pollTimer) clearInterval(pollTimer);
      document.getElementById('statusBox').classList.add('hidden');
      document.getElementById('codeDisplay').classList.add('hidden');
      document.getElementById('sessionDisplay').classList.add('hidden');
      if (mode === 'pair') {
        document.getElementById('pairSection').classList.remove('hidden');
        document.getElementById('qrSection').classList.add('hidden');
        document.getElementById('tabPair').className = 'py-2.5 text-sm font-semibold rounded-lg bg-red-600 text-white transition';
        document.getElementById('tabQr').className = 'py-2.5 text-sm font-semibold rounded-lg text-slate-300 hover:text-white transition';
      } else {
        document.getElementById('pairSection').classList.add('hidden');
        document.getElementById('qrSection').classList.remove('hidden');
        document.getElementById('tabQr').className = 'py-2.5 text-sm font-semibold rounded-lg bg-red-600 text-white transition';
        document.getElementById('tabPair').className = 'py-2.5 text-sm font-semibold rounded-lg text-slate-300 hover:text-white transition';
      }
    }
    function showStatus(msg) {
      document.getElementById('statusBox').classList.remove('hidden');
      document.getElementById('statusText').textContent = msg;
    }
    function copyText(elementId) {
      const el = document.getElementById(elementId);
      const val = el.value !== undefined ? el.value : el.textContent;
      const temp = document.createElement('textarea');
      temp.value = val;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      showStatus('✅ Copied to clipboard!');
    }
    function startPolling(sessionId) {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        try {
          const res = await fetch('/api/status/' + sessionId);
          const data = await res.json();
          if (data.status === 'connected' && data.session) {
            clearInterval(pollTimer);
            document.getElementById('codeDisplay').classList.add('hidden');
            document.getElementById('qrContainer').classList.add('hidden');
            document.getElementById('sessionDisplay').classList.remove('hidden');
            document.getElementById('sessionVal').value = data.session;
            showStatus('🎉 Connected! RFK~ Session ID sent to your WhatsApp.');
          } else if (data.status === 'error') {
            clearInterval(pollTimer);
            showStatus('❌ ' + (data.message || 'Session expired. Please try again.'));
          }
        } catch (_) {}
      }, 2500);
    }
    async function requestPairing() {
      const phone = document.getElementById('phoneInput').value.replace(/[^0-9]/g, '');
      if (phone.length < 10) return showStatus('⚠️ Please enter a valid phone number (e.g., 919876543210).');
      document.getElementById('codeDisplay').classList.add('hidden');
      document.getElementById('sessionDisplay').classList.add('hidden');
      showStatus('⏳ Generating Pairing Code... Please wait...');
      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone }),
        });
        const data = await res.json();
        if (data.code) {
          showStatus('Enter this code in WhatsApp → Linked Devices → Link with phone number:');
          document.getElementById('pairingCodeVal').textContent = data.code;
          document.getElementById('codeDisplay').classList.remove('hidden');
          startPolling(data.id);
        } else {
          showStatus('❌ ' + (data.error || 'Failed to generate pairing code.'));
        }
      } catch (err) {
        showStatus('❌ Server error. Please try again.');
      }
    }
    async function requestQR() {
      document.getElementById('qrContainer').classList.add('hidden');
      document.getElementById('sessionDisplay').classList.add('hidden');
      showStatus('⏳ Generating QR Code... Please wait...');
      try {
        const res = await fetch('/api/qr');
        const data = await res.json();
        if (data.qr) {
          showStatus('Scan this QR code from WhatsApp → Linked Devices:');
          document.getElementById('qrImage').src = data.qr;
          document.getElementById('qrContainer').classList.remove('hidden');
          startPolling(data.id);
        } else {
          showStatus('❌ ' + (data.error || 'Failed to generate QR code.'));
        }
      } catch (err) {
        showStatus('❌ Server error. Please try again.');
      }
    }
  </script>
</body>
</html>`);
});

const pendingSessions = new Map();

async function createAuthSession(mode, phoneNumber = '') {
  const id = 'rfk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const authDir = path.join(SESSIONS_DIR, id);
  fs.mkdirSync(authDir, { recursive: true });

  pendingSessions.set(id, { status: 'waiting', session: null });
  let resolved = false;
  let activeSock = null;

  const timeout = setTimeout(() => {
    pendingSessions.set(id, { status: 'error', message: 'Timed out. Please try again.' });
    try { if (activeSock) activeSock.end(); } catch (_) {}
    cleanupSession(authDir);
  }, 180000);

  return new Promise(async (resolve, reject) => {
    async function connectSocket(isInitial = false) {
      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      const { version } = await fetchLatestBaileysVersion();

      const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
        },
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
      });
      activeSock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (isInitial && mode === 'qr' && qr && !resolved) {
          resolved = true;
          const qrDataUrl = await QRCode.toDataURL(qr);
          resolve({ id, qr: qrDataUrl });
        }

        if (connection === 'open') {
          clearTimeout(timeout);
          try {
            await saveCreds();
            await delay(3000);
            const credsPath = path.join(authDir, 'creds.json');
            const credsRaw = fs.existsSync(credsPath) ? fs.readFileSync(credsPath, 'utf8') : JSON.stringify(state.creds);
            const sessionString = 'RFK~' + Buffer.from(credsRaw).toString('base64');
            pendingSessions.set(id, { status: 'connected', session: sessionString });
            try {
              const rawId = sock.user?.id || (phoneNumber + '@s.whatsapp.net');
              const userJid = rawId.split(':')[0].replace(/@.*/, '') + '@s.whatsapp.net';
              const sent = await sock.sendMessage(userJid, { text: sessionString });
              await sock.sendMessage(userJid, {
                text: `╭━━━〔 ☭ *RFK BOT* ☭ 〕━━━╮\n┃ ✅ *RFK~ Session ID Generated!*\n┃ ⚠️ Do not share this ID with anyone.\n╰━━━━━━━━━━━━━━━━━━╯\n> *RFK MODS*`,
              }, { quoted: sent });
            } catch (msgErr) {
              console.error('Message send note:', msgErr.message);
            }
          } catch (err) {
            console.error('Creds error:', err);
            pendingSessions.set(id, { status: 'error', message: 'Error: ' + err.message });
          } finally {
            await delay(3000);
            try { sock.end(); } catch (_) {}
            cleanupSession(authDir);
          }
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          // Reconnect automatically when WhatsApp requires restart (515) after pairing
          if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
            connectSocket(false);
          } else if (statusCode === DisconnectReason.loggedOut) {
            clearTimeout(timeout);
            pendingSessions.set(id, { status: 'error', message: 'Logged out. Try again.' });
            cleanupSession(authDir);
          }
        }
      });

      if (isInitial && mode === 'pair') {
        setTimeout(async () => {
          try {
            const code = await sock.requestPairingCode(phoneNumber);
            if (!resolved) {
              resolved = true;
              resolve({ id, code });
            }
          } catch (err) {
            clearTimeout(timeout);
            cleanupSession(authDir);
            if (!resolved) {
              resolved = true;
              reject(err);
            }
          }
        }, 2500);
      }
    }

    connectSocket(true);
  });
}

app.post('/api/pair', async (req, res) => {
  try {
    const phone = String(req.body.phone || '').replace(/[^0-9]/g, '');
    if (phone.length < 10) return res.status(400).json({ error: 'Invalid phone number' });
    const result = await createAuthSession('pair', phone);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Could not generate pairing code. Try again.' });
  }
});

app.get('/api/qr', async (req, res) => {
  try {
    const result = await createAuthSession('qr');
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Could not generate QR code. Try again.' });
  }
});

app.get('/api/status/:id', (req, res) => {
  const data = pendingSessions.get(req.params.id);
  if (!data) return res.json({ status: 'error', message: 'Session not found' });
  res.json(data);
});

app.listen(PORT, () => {
  console.log(`☭ RFK BOT ☭ Session Generator running on port ${PORT}`);
});
