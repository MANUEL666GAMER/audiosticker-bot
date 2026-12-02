// Offline self-check: ffmpeg conversion + the patched protobuf layout. Does not touch WhatsApp.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { proto } from '@whiskeysockets/baileys'
import pb from 'protobufjs/minimal.js'
const { Reader } = pb
import { FFMPEG, toOpus } from './audiosticker.js'

// 1. ffmpeg: 15 s of sine -> opus capped at 10 s
const r = spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=15', '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 26 })
assert.equal(r.status, 0, r.stderr.toString())
const wav = r.stdout
const { ogg, seconds } = toOpus(wav)
assert.equal(ogg.subarray(0, 4).toString(), 'OggS')
assert.equal(seconds, 10)

// 2. protobuf: field 134 -> field 1 -> field 26 -> sticker { 24=0, 26=audio }
const fields = (buf) => {
  const r = Reader.create(buf), out = []
  while (r.pos < r.len) {
    const tag = r.uint32(), f = tag >>> 3, wt = tag & 7
    out.push([f, wt === 2 ? r.bytes() : wt === 0 ? r.int32() : r.skipType(wt)])
  }
  return out
}
const get = (list, f) => list.find(([n]) => n === f)?.[1]

const audio = { url: 'u', directPath: 'd', mimetype: 'audio/ogg; codecs=opus', seconds: 3, ptt: true }
const sticker = { url: 's', mimetype: 'image/webp', isAnimated: false }
const secret = Buffer.alloc(32, 7)
const bytes = proto.Message.encode({ audioStickerMessage: { sticker, audio }, messageContextInfo: { messageSecret: secret } }).finish()

const top = fields(bytes)
assert.deepEqual(get(fields(get(top, 35)), 3), secret) // messageContextInfo kept
const stickerFields = fields(get(fields(get(fields(get(top, 134)), 1)), 26))
assert.equal(get(stickerFields, 24), 0)
const decoded = proto.Message.AudioMessage.decode(get(stickerFields, 26))
assert.equal(decoded.url, 'u')
assert.equal(decoded.seconds, 3)
assert.equal(Buffer.from(get(stickerFields, 1)).toString(), 's') // original sticker fields intact

// 3. normal messages encode exactly as before
const normal = { conversation: 'hola' }
assert.deepEqual(proto.Message.encode(normal).finish(), Buffer.from([10, 4, ...Buffer.from('hola')]))

console.log('OK')
