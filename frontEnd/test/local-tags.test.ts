import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { TagLib } from 'taglib-wasm'
import { processTags } from '../src/local/tags.worker'
import { changesFor, previewTags, saveTags, selectedTags, type TagValues } from '../src/local/tags'
import type { LocalTrack } from '../src/local/types'

const signal = new AbortController().signal
const tags: TagValues = { title: 'One', artist: 'Two', album: 'Demo', albumArtist: 'Group', genre: 'Test', year: '2025' }

function silence() {
  const bytes = Buffer.alloc(44 + 16000)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24)
  bytes.writeUInt32LE(16000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  return new File([bytes], 'demo.wav', { type: 'audio/wav' })
}

it('edits only checked fields, supports explicit clearing and rejects invalid years', () => {
  const patch = selectedTags({ ...tags, album: '  ', title: 'Ignored', artist: '  New  ' }, ['album', 'artist', 'genre'])
  expect(patch).toEqual({ album: '', artist: 'New', genre: 'Test' })
  expect(changesFor(tags, patch)).toEqual({ album: '', artist: 'New' })
  expect(selectedTags(tags, [])).toEqual({})
  expect(() => selectedTags({ ...tags, year: '0000' }, ['year'])).toThrow('四位年份')
})

it('skips unsupported, oversized, or stale selections before invoking a worker or requesting write access', async () => {
  const getFileHandle = vi.fn(async () => ({ getFile: silence }))
  const requestPermission = vi.fn()
  const directory = { getFileHandle, requestPermission } as unknown as FileSystemDirectoryHandle
  const tracks = [{ path: 'audio.aac' }, { path: 'huge.mp3', size: 257 * 1024 * 1024 }, { path: 'demo.wav', size: 1 }] as LocalTrack[]
  const result = await previewTags({ directory, tracks, name: 'Test' }, { artist: 'New' }, signal, vi.fn())
  expect(result.rows).toEqual([])
  expect(result.skipped).toHaveLength(3)
  expect(getFileHandle).toHaveBeenCalledExactlyOnceWith('demo.wav')
  expect(requestPermission).not.toHaveBeenCalled()
})

it('does not create a backup or touch originals if write permission is denied', async () => {
  const getDirectoryHandle = vi.fn()
  const requestPermission = vi.fn().mockResolvedValue('denied')
  const dir = { requestPermission, getDirectoryHandle } as unknown as FileSystemDirectoryHandle
  const row = { path: 'album/demo.wav', file: silence(), before: tags, changes: { album: 'New' } }
  await expect(saveTags(dir, [row], signal, vi.fn(), vi.fn())).rejects.toThrow('未获得写入权限')
  expect(requestPermission).toHaveBeenCalledExactlyOnceWith({ mode: 'readwrite' })
  expect(getDirectoryHandle).not.toHaveBeenCalled()
})

it('reopens actual TagLib WebAssembly output and preserves artwork, dates, track numbering and other fields', async () => {
  const wasm = createRequire(import.meta.url).resolve('taglib-wasm/taglib-web.wasm')
  const lib = await TagLib.initialize({ wasmBinary: readFileSync(wasm) })
  const wav = silence()
  const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const original = await lib.open(wav, { partial: false })
  let source: File
  try {
    original.setProperties({ trackNumber: '03/12', comment: 'keep me', date: '2024-08-20' })
    original.setPictures([{ type: 'FrontCover', mimeType: 'image/png', data: image }])
    original.save()
    source = new File([original.getFileBuffer()], wav.name, { type: wav.type })
  } finally {
    original.dispose()
  }
  const { output } = await processTags(lib, source, tags)
  const tagged = new File([output!], wav.name)
  expect((await processTags(lib, tagged)).before).toEqual(tags)
  const edited = await processTags(lib, tagged, { album: '修改后的专辑', genre: '' })
  const file = await lib.open(new File([edited.output!], wav.name), { partial: false })
  try {
    expect(file.properties()).toMatchObject({
      artist: ['Two'], title: ['One'], album: ['修改后的专辑'], albumArtist: ['Group'],
      comment: ['keep me'], trackNumber: ['03/12'], date: ['2025-08-20'],
    })
    expect(file.getProperty('genre')).toBeUndefined()
    expect(file.getPictures()[0].data).toEqual(image)
    expect(file.audioProperties()?.durationMs).toBe(1000)
  } finally {
    file.dispose()
  }
  await expect(processTags(lib, new File([wav], 'wrong.mp3'), tags)).rejects.toThrow()
})
