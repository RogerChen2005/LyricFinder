import { TagLib } from 'taglib-wasm'
import wasmUrl from 'taglib-wasm/taglib-web.wasm?url'

// Work on a private in-memory copy. The page terminates the worker after each export.
async function embed(lib: TagLib, audio: File, image: Blob, data: Uint8Array) {
  const file = await lib.open(audio, { partial: false })
  try {
    const others = file.getPictures().filter(p => p.type !== 'FrontCover')
    file.setPictures([{ type: 'FrontCover', mimeType: image.type, data }, ...others])
    file.save()
    return file.getFileBuffer()
  } finally {
    file.dispose()
  }
}

self.onmessage = async ({ data: { audio, image } }: MessageEvent<{ audio: File; image: Blob }>) => {
  try {
    const lib = await TagLib.initialize({ wasmUrl })
    const data = new Uint8Array(await image.arrayBuffer())
    const output = await embed(lib, audio, image, data)
    // Verify serialized tags, since in-memory tag changes need not survive every container.
    const check = await lib.open({ name: audio.name, data: output }, { partial: false })
    try {
      const cover = check.getPictures().find(p => p.type === 'FrontCover')
      if (!cover || cover.data.length !== data.length || !data.every((byte, i) => cover.data[i] === byte)) {
        throw new Error('Missing artwork')
      }
    } finally {
      check.dispose()
    }
    self.postMessage(new Blob([output], { type: audio.type || 'application/octet-stream' }))
  } catch {
    self.postMessage(null)
  }
}
