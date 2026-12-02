import makeWASocket, { useMultiFileAuthState, downloadContentFromMessage, fetchLatestBaileysVersion, DisconnectReason, Browsers } from '@whiskeysockets/baileys'
import https from 'node:https'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import { sendAudioSticker, videoToWebp } from './audiosticker.js'

const CMD = '.audiosticker'
const pending = new Map() // sender -> { webp, exp }: the sticker waiting for its audio (60 s)

const download = async (m, type) => {
  let buf = Buffer.alloc(0)
  for await (const c of await downloadContentFromMessage(m, type)) buf = Buffer.concat([buf, c])
  return buf
}

async function onMessage(sock, m) {
  const msg = m.message
  const text = msg?.conversation || msg?.extendedTextMessage?.text
  if (text?.trim().toLowerCase() !== CMD) return
  const q = msg.extendedTextMessage?.contextInfo?.quotedMessage
  const jid = m.key.remoteJid
  const who = m.key.participant || jid
  const say = (t) => sock.sendMessage(jid, { text: t }, { quoted: m })

  if (q?.stickerMessage) {
    pending.set(who, { webp: await download(q.stickerMessage, 'sticker'), exp: Date.now() + 60_000 })
    return say(`✅ Sticker seleccionado. Ahora responde a un audio (máx. 10 s) con ${CMD}`)
  }
  if (q?.audioMessage) {
    const p = pending.get(who)
    if (!p || p.exp < Date.now()) return say(`Primero responde a un sticker con ${CMD}`)
    pending.delete(who)
    return sendAudioSticker(sock, jid, p.webp, await download(q.audioMessage, 'audio'))
  }
  if (q?.videoMessage) {
    const video = await download(q.videoMessage, 'video')
    return sendAudioSticker(sock, jid, videoToWebp(video), video, 5)
  }
  return say(`Responde a un video, o a un sticker y luego a un audio, con ${CMD}`)
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth')
  const { version } = await fetchLatestBaileysVersion()
  const sock = makeWASocket({ version, auth: state, logger: pino({ level: 'warn' }), fetchAgent: new https.Agent({ family: 4 }), browser: Browsers.macOS('Chrome') })
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) qrcode.generate(qr, { small: true })
    if (connection === 'open') console.log('Listo. Responde a un sticker con', CMD)
    if (connection === 'close') {
      if (lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut) return console.log('Sesión cerrada: borra la carpeta auth y vuelve a escanear el QR.')
      start()
    }
  })
  sock.ev.on('messages.upsert', ({ messages }) => {
    for (const m of messages) onMessage(sock, m).catch((e) => { console.error(e); sock.sendMessage(m.key.remoteJid, { text: '⚠️ ' + e.message }, { quoted: m }) })
  })
}

start()