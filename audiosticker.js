import { prepareWAMessageMedia, generateMessageIDV2, proto } from '@whiskeysockets/baileys'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import pb from 'protobufjs/minimal.js'

export const FFMPEG = ffmpegPath || 'ffmpeg'

// shortcut: Baileys' proto has no audio-in-sticker fields, so we patch encode. Breaks if WhatsApp changes the
// layout (field 134 -> 1 -> 26 -> sticker, audio at sticker field 26); re-check against a real audio sticker.
const origEncode = proto.Message.encode
proto.Message.encode = (msg, w) => {
  // `stickerMessage` rides along only so Baileys tags the stanza as a sticker (type=media, mediatype=sticker); never encode it.
  const { audioStickerMessage: a, stickerMessage: _marker, ...rest } = msg
  if (!a) return origEncode(msg, w)
  const out = origEncode(rest, w)
  const W = pb.Writer
  const audio = proto.Message.AudioMessage.encode(a.audio).finish()
  const sticker = Buffer.concat([
    proto.Message.StickerMessage.encode(a.sticker).finish(),
    W.create().uint32(192).int32(0).uint32(210).bytes(audio).finish(), // field 24 = 0, field 26 = AudioMessage
  ])
  const inner = W.create().uint32(210).bytes(sticker).finish() // Message.stickerMessage = 26
  return out.uint32(1074).bytes(W.create().uint32(10).bytes(inner).finish()) // Message field 134 -> FutureProof.message = 1
}

function ff(input, args, ext) {
  const dir = mkdtempSync(join(tmpdir(), 'audiosticker-'))
  try {
    writeFileSync(join(dir, 'in'), input)
    const out = join(dir, 'out.' + ext)
    const r = spawnSync(FFMPEG, ['-y', '-i', join(dir, 'in'), ...args, out], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error('ffmpeg falló (¿el video tiene audio?): ' + (r.stderr || r.error).toString().slice(-200))
    return { file: readFileSync(out), log: r.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Any audio/video -> OGG/Opus mono, capped at `max` seconds (10 for a still sticker, 5 for a video one).
export function toOpus(input, max = 10) {
  const { file, log } = ff(input, ['-vn', '-t', String(max), '-c:a', 'libopus', '-b:a', '48k', '-ac', '1', '-ar', '48000'], 'ogg')
  const t = [...log.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop()
  const seconds = t ? Math.min(max, Math.max(1, Math.ceil(+t[1] * 3600 + +t[2] * 60 + +t[3]))) : 1
  return { ogg: file, seconds }
}

// Video -> animated 512x512 WebP, first 5 s, retrying at lower quality until it fits WhatsApp's ~1 MB sticker limit.
export function videoToWebp(input) {
  for (const [fps, q] of [[10, 50], [8, 36], [6, 24]]) {
    const vf = `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
    const { file } = ff(input, ['-an', '-t', '5', '-vf', vf, '-c:v', 'libwebp', '-lossless', '0', '-quality', String(q), '-loop', '0'], 'webp')
    if (file.length < 900_000) return file
  }
  throw new Error('El video es demasiado pesado para un sticker')
}

export async function sendAudioSticker(sock, jid, webp, audio, maxSec = 10) {
  const t0 = Date.now(), lap = (what) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${what}`)
  const opts = { upload: sock.waUploadToServer, mediaUploadTimeoutMs: 60_000 }
  const { ogg, seconds } = toOpus(audio, maxSec)
  const { audioMessage } = await prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds }, opts)
  lap('audio subido')
  audioMessage.waveform = Uint8Array.from({ length: 64 }, () => 20 + Math.floor(Math.random() * 60))
  const { stickerMessage } = await prepareWAMessageMedia({ sticker: webp, isAnimated: webp.includes('ANIM') }, opts)
  lap('sticker subido')
  await sock.relayMessage(
    jid,
    { audioStickerMessage: { sticker: stickerMessage, audio: audioMessage }, stickerMessage, messageContextInfo: { messageSecret: randomBytes(32) } },
    { messageId: generateMessageIDV2(sock.user?.id) },
  )
  lap('enviado')
}