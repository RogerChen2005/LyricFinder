import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useLocalLibrary } from '@/stores/local'
import { initialCriteria } from './filters'
import { defaultColumns } from './catalog'
import { loadView, locationOf, sameLocation, saveView, tabOf, type Order, type Tab, type ViewPoint, type ViewQuery } from './view-memory'

export function useLibraryView(panel: Ref<HTMLElement | undefined>, onNavigate: () => void) {
  const library = useLocalLibrary()
  const route = useRoute()
  const router = useRouter()
  const rootId = ref('')
  const location = ref<ViewQuery>({})
  const view = computed(() => tabOf(location.value))
  const page = ref(1)
  const criteria = ref(initialCriteria())
  const sort = ref<Order>('title')
  const wall = ref(false)
  const columns = ref([...defaultColumns])
  let trail: ViewPoint[] = []
  let started = false
  let restoring = false
  let pending = 0

  function snapshot(): ViewPoint {
    return { location: location.value, page: page.value, top: panel.value?.scrollTop || 0,
      query: library.query, order: sort.value, criteria: criteria.value }
  }
  function persist() {
    clearTimeout(pending)
    if (!started || restoring || !library.roots.length || library.temporary.has(rootId.value)) return
    if (rootId.value && !library.byId.has(rootId.value)) return
    saveView(rootId.value, { current: snapshot(), trail, wall: wall.value, columns: columns.value })
  }
  function schedule() {
    clearTimeout(pending)
    pending = window.setTimeout(persist, 180)
  }
  function changePage(number: number) {
    page.value = number
    panel.value?.scrollTo(0, 0)
  }
  function resetFilters() {
    criteria.value = initialCriteria()
    library.query = ''
  }
  function address(id: string, query: ViewQuery) {
    return { path: '/local', query: id ? { ...query, root: id } : query }
  }

  function visit(id: string, target: ViewQuery, fresh = false) {
    const switched = !started || id !== rootId.value
    let point: ViewPoint | undefined
    if (switched) {
      persist()
      const stored = loadView(id)
      columns.value = stored?.columns ?? [...defaultColumns]
      wall.value = stored?.wall ?? false
      if (stored && !fresh && (!Object.keys(target).length || sameLocation(target, stored.current.location))) {
        point = stored.current
        target = point.location
      }
      trail = point ? stored!.trail : []
    } else if (fresh) trail = []
    else {
      const index = trail.findIndex(item => sameLocation(item.location, target))
      if (index >= 0) {
        point = trail[index]
        trail = trail.slice(0, index)
      } else if (!sameLocation(location.value, target)) {
        trail = [...trail.slice(-9), snapshot()]
      } else return
    }

    started = restoring = true
    onNavigate()
    rootId.value = id
    location.value = target
    criteria.value = point?.criteria ?? initialCriteria()
    if (id || !library.byId.has(criteria.value.root)) criteria.value.root = ''
    library.query = point?.query ?? ''
    sort.value = point?.order ?? (target.list ? 'custom' : view.value === 'recent' ? 'last' : view.value === 'album' ? 'album' : 'title')
    page.value = point?.page ?? 1
    restoring = false
    nextTick(() => {
      const tabs = panel.value?.querySelector<HTMLElement>('.tabs')
      const active = tabs?.querySelector<HTMLElement>('[aria-pressed=true]')
      if (tabs && active) tabs.scrollLeft += active.getBoundingClientRect().left - tabs.getBoundingClientRect().left - (tabs.clientWidth - active.offsetWidth) / 2
      panel.value?.scrollTo(0, point?.top ?? 0)
      persist()
    })
  }
  function go(tab: Tab, detail?: ViewQuery) {
    const target = { view: tab, ...detail }
    if (!detail) visit(rootId.value, target, true)
    void router.push(address(rootId.value, target))
  }
  function back() {
    const previous = trail[trail.length - 1]
    if (previous) void router.push(address(rootId.value, previous.location))
    else go(view.value)
  }
  function reset(id = '') {
    visit(id, { view: 'songs' }, true)
    void router.push(address(id, { view: 'songs' }))
  }

  watch([() => library.ready, () => route.fullPath, () => library.roots], () => {
    if (!library.ready || route.path !== '/local') return
    const requested = typeof route.query.root === 'string' ? route.query.root : ''
    const id = library.byId.has(requested) ? requested : ''
    const target = id === requested ? locationOf(route.query) : {}
    visit(id, target)
    if (requested !== id || !sameLocation(target, location.value)) void router.replace(address(id, location.value))
  }, { immediate: true })
  watch([() => library.query, criteria, sort], () => {
    if (restoring) return
    changePage(1)
    schedule()
  }, { deep: true, flush: 'sync' })
  watch([columns, wall, page], schedule, { deep: true })
  onMounted(() => window.addEventListener('pagehide', persist))
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', persist)
    persist()
  })
  return { rootId, location, view, page, criteria, sort, columns, wall, go, back, reset, resetFilters, changePage, schedule }
}
