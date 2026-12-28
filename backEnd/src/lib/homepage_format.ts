import type { DiscoverList, DiscoverResult, DiscoverSection, SongRef } from '../types'
import { normalizeSong, type UpstreamSong } from './songs'

const blocks = new Map([
  ['HOMEPAGE_BLOCK_PLAYLIST_RCMD', 'playlist'],
  ['HOMEPAGE_BLOCK_STYLE_RCMD', 'song'],
  ['HOMEPAGE_BLOCK_OLD_SUBSCRIBE_ARTIST_NEW', 'song'],
  ['HOMEPAGE_BLOCK_MGC_PLAYLIST', 'playlist'],
])
interface Resource {
  resourceType?: string
  resourceId?: string | number
  uiElement?: { mainTitle?: { title?: string }; image?: { imageUrl?: string } }
  resourceExtInfo?: { songData?: UpstreamSong; song?: UpstreamSong }
}
interface Block {
  blockCode: string
  uiElement?: { subTitle?: { title?: string }; mainTitle?: { title?: string } }
  creatives?: { resources?: Resource[]; creativeId?: string | number }[]
}

export function homepage_format(src: unknown): DiscoverResult {
  const sections: DiscoverSection[] = []
  for (const block of (src as { blocks?: Block[] })?.blocks ?? []) {
    const kind = blocks.get(block.blockCode)
    if (!kind) continue
    const title = block.uiElement?.subTitle?.title ?? block.uiElement?.mainTitle?.title ?? ''
    if (kind === 'playlist') {
      const items: DiscoverList[] = []
      for (const creative of block.creatives ?? []) {
        const item = creative.resources?.[0]
        const id = Number(item?.resourceId ?? creative.creativeId)
        if (!item?.uiElement || !id) continue
        items.push({ id, name: item.uiElement.mainTitle?.title ?? '', cover_img: item.uiElement.image?.imageUrl ?? '' })
      }
      if (items.length) sections.push({ title, type: 'playlist', items })
    } else {
      const items: SongRef[] = []
      for (const creative of block.creatives ?? []) {
        for (const resource of creative.resources ?? []) {
          const ext = resource.resourceExtInfo
          const song = ext?.songData ?? ext?.song
          if (resource.resourceType === 'song' && song) items.push(normalizeSong(song))
        }
      }
      if (items.length) sections.push({ title, type: 'song', items })
    }
  }
  return { sections }
}
