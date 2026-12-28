export function searchTarget(text: string) {
  const key = text.trim()
  if (!key) return
  if (/^https?:\/\//i.test(key)) {
    try {
      const link = new URL(key)
      if (['music.163.com', 'y.music.163.com'].includes(link.hostname)) {
        const target = link.hash.startsWith('#/') ? new URL(link.hash.slice(1), link.origin) : link
        const match = target.pathname.match(/\/(artist|album|playlist)(?:\/(\d+))?\/?$/)
        const id = match?.[2] || target.searchParams.get('id')
        if (match && id && /^[1-9]\d*$/.test(id)) return { path: '/' + match[1], query: { id } }
      }
    } catch { /* A malformed URL may still be a valid search term. */ }
  }
  return { path: '/search/all', query: { key } }
}
