import { defineComponent, h } from 'vue'
import {
  ArrowRight, ChevronDown, CircleUserRound, Disc3, Download, Ellipsis, Heart, House, Info,
  ListMusic, ListPlus, ListVideo, Maximize2, Music2, Pause, Pencil, Play, RefreshCw,
  Repeat, Repeat1, Search, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Trash2,
  Volume2, VolumeX, X, Library,
} from '@lucide/vue'

// Keep only the glyphs used by the app in the production bundle.
const icons = {
  home: House, library: Library, user: CircleUserRound, search: Search, wrench: SlidersHorizontal,
  'list-ul': ListMusic, 'info-circle': Info, 'right-arrow-alt': ArrowRight,
  'dots-horizontal-rounded': Ellipsis, 'list-plus': ListPlus, 'add-to-queue': ListPlus,
  edit: Pencil, music: Music2, disc: Disc3, playlist: ListVideo, download: Download,
  repeat: Repeat, once: Repeat1, shuffle: Shuffle, volume: Volume2, muted: VolumeX,
  play: Play, pause: Pause, next: SkipForward, previous: SkipBack, heart: Heart,
  trash: Trash2, expand: Maximize2, down: ChevronDown, x: X, refresh: RefreshCw,
}
const sizes: Record<string, string> = { xs: '14px', sm: '20px', md: '26px', lg: '40px' }
const filled = new Set(['play', 'pause', 'next', 'previous'])

export default defineComponent({
  name: 'AppIcon',
  props: {
    name: { type: String, required: true },
    color: { type: String, default: 'currentColor' },
    size: { type: String, default: '22px' },
  },
  setup(props) {
    return () => h(icons[props.name as keyof typeof icons], {
      size: sizes[props.size] ?? props.size,
      color: props.color,
      strokeWidth: filled.has(props.name) ? 1.35 : 1.8,
      fill: filled.has(props.name) ? 'currentColor' : 'none',
      'aria-hidden': 'true',
      style: { flexShrink: 0, verticalAlign: 'middle' },
    })
  },
})
