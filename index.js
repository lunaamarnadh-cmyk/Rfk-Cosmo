const express = require('express');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers
} = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.use(express.static('public'));

const PREFIX = process.env.SESSION_PREFIX || 'RFKMD~';

app.post('/api/session', async (req, res) => {
  const { method = 'pair', phone } = req.body;
  const sessionDir = `./temp_auth_${Date.now()}`;

  try {
    const { state } = await useMultiFileAuthState(sessionDir);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      auth: state,
      printQRInTerminal: false
    });

    let responded = false;

    if (method === 'pair') {
      if (!phone) return res.status(400).json({ error: 'ഫോൺ നമ്പർ നൽകുക (ഉദാ: 919876543210)' });
      const cleanPhone = phone.replace(/[^0-9]/g, '');
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(cleanPhone);
          if (!responded) {
            responded = true;
            res.json({ type: 'pair', code });
          }
        } catch (err) {
          if (!responded) {
            responded = true;
            res.status(500).json({ error: err.message });
          }
        }
      }, 2000);
    }

    sock.ev.on('connection.update', async (update) => {
      const { qr, connection } = update;

      if (qr && method === 'qr' && !responded) {
        responded = true;
        const qrDataUrl = await QRCode.toDataURL(qr);
        res.json({ type: 'qr', qr: qrDataUrl });
      }

      if (connection === 'open') {
        const sessionPayload = Buffer.from(JSON.stringify(state.creds)).toString('base64');
        const sessionId = `${PREFIX}${sessionPayload}`;

        if (sock.user && sock.user.id) {
          const jid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
          await sock.sendMessage(jid, { text: `നിങ്ങളുടെ Session ID:\n\n${sessionId}` });
        }

        setTimeout(async () => {
          try { await sock.logout(); } catch (_) {}
        }, 2000);
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Session site running on port ${PORT}`));
