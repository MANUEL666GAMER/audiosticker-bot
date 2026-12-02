# audiosticker-bot

Bot de WhatsApp que crea **stickers con audio** (los "sound stickers" nativos de WhatsApp). Mínimo a propósito: un comando, sin menús ni extras.

Usa [Baileys](https://github.com/WhiskeySockets/Baileys) (WhatsApp Web no oficial) y ffmpeg (incluido vía `ffmpeg-static`, no hay que instalarlo).

## Uso

Responde con `.audiosticker` a:

- **Un video:** el bot lo convierte en sticker animado y le pone el audio del mismo video (primeros 5 s).
- **Un sticker:** el bot lo guarda; en menos de 60 s responde a un audio o nota de voz (máx. 10 s) con `.audiosticker` y te devuelve el sticker con sonido.

Quien lo recibe toca el sticker para escucharlo. El audio no se reproduce solo.

## Instalación

Requisitos: [Node.js](https://nodejs.org) 20 o más nuevo.

```bash
npm install
npm start
```

Escanea el QR que aparece en la terminal desde WhatsApp: **Ajustes > Dispositivos vinculados > Vincular dispositivo**. La sesión se guarda en `auth/`; las siguientes veces no pide QR.

Para probarlo tú solo, escribe en el chat contigo mismo. El equipo debe estar encendido con `npm start` corriendo para que el bot responda.

```bash
npm test   # prueba sin conectarse: conversión con ffmpeg y estructura del mensaje
```

## Cómo funciona

Baileys no soporta stickers con audio, así que `audiosticker.js` parchea la codificación protobuf de `proto.Message`:

1. El audio se convierte a OGG/Opus y el sticker a WebP con ffmpeg.
2. Ambos se suben con `prepareWAMessageMedia`.
3. El mensaje se envía con `relayMessage` con esta estructura: campo `134` del mensaje, que envuelve el sticker; dentro del sticker, el audio va en el campo `26`.

## Limitaciones y riesgos

- **No es oficial.** Si WhatsApp o Baileys cambian el formato, el parche puede dejar de funcionar.
- **Riesgo de baneo.** Los bots sobre cuentas normales pueden ser bloqueados. Usa un número secundario si lo vas a dejar corriendo para otros.
- **Nunca subas `auth/`** a git ni la compartas: da control de la cuenta vinculada (ya está en `.gitignore`).
- Los audios y videos pasan por tu equipo y los servidores de WhatsApp; no se guardan.
- Solo soporta stickers y videos que ya tengas; no convierte fotos.
- Límites: audio de 10 s con sticker, 5 s con video; el sticker animado debe pesar menos de ~1 MB.

## Créditos

La estructura del mensaje salió de proyectos públicos que ya lo resolvieron, como [sound-sticker-whatsapp](https://github.com/Jalalkhan96/sound-sticker-whatsapp) y [este gist](https://gist.github.com/dnuzi/5117d93a7d3f24c5fa7d4278c748653a).
