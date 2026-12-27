import { defineComponent, h } from 'vue'

// Bundle only the glyphs used by the app. The Boxicons web component fetches from a CDN.
const assets = import.meta.glob<string>([
  '/node_modules/boxicons/svg/regular/bx-{home,list-ul,download,wrench,user,info-circle,search,music,x,dots-horizontal-rounded}.svg',
  '/node_modules/boxicons/svg/regular/bx-{volume-full,skip-previous,skip-next,play,pause,repeat,shuffle,collapse-alt}.svg',
  '/node_modules/boxicons/svg/regular/bx-{right-arrow-alt,list-plus,add-to-queue}.svg',
  '/node_modules/boxicons/svg/solid/bxs-{playlist,download,music}.svg',
], { eager: true, exhaustive: true, query: '?inline', import: 'default' })

const icons = new Map(Object.entries(assets).map(([file, url]) => [file.split('/').pop()!, url]))
const sizes: Record<string, string> = { xs: '0.8rem', sm: '1.55rem', md: '2.25rem', lg: '3rem' }
const labels: Record<string, string> = {
  'skip-previous': '上一首', 'skip-next': '下一首', play: '播放', pause: '暂停',
  repeat: '切换播放模式', shuffle: '切换播放模式', playlist: '播放队列',
  download: '添加到下载队列', 'collapse-alt': '收起播放器',
}

export default defineComponent({
  name: 'BoxIcon',
  props: {
    name: { type: String, required: true },
    type: { type: String, default: 'regular' },
    color: { type: String, default: 'currentColor' },
    size: { type: String, default: '24px' },
  },
  setup(props, { attrs }) {
    return () => {
      const { name, type, color, size } = props
      // Some icons have a single variant, e.g. solid playlist and regular repeat.
      const regular = icons.get(`bx-${name}.svg`)
      const solid = icons.get(`bxs-${name}.svg`)
      const url = type === 'solid' ? solid ?? regular : regular ?? solid
      const edge = sizes[size] ?? size
      const mask = `url("${url}") center / contain no-repeat`
      const action = attrs.onClick ? {
        role: 'button', tabindex: 0, 'aria-label': labels[name] ?? name,
        onKeydown(event: KeyboardEvent) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.click()
          }
        },
      } : { 'aria-hidden': 'true' }
      // Keep the existing box-icon selectors and the full hover/click target.
      return h('box-icon', {
        name, type, ...action,
        style: { display: 'inline-block', width: edge, height: edge, color, flexShrink: 0 },
      }, url ? h('span', {
        style: {
          display: 'block', width: '100%', height: '100%', backgroundColor: 'currentColor',
          mask, WebkitMask: mask, pointerEvents: 'none',
        },
      }) : undefined)
    }
  },
})
