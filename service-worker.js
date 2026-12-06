// The production build prepends the cache fingerprint and precache file list.
const scope = self.registration.scope
const shell = new URL('index.html', scope).href
const cachePrefix = `muramasa:${scope}:`
const cacheName = cachePrefix + buildId
const assetUrls = new Set(precacheFiles.map((file) => new URL(file, scope).href))

self.addEventListener('install', (event) => {
  const requests = [...assetUrls].map((url) => new Request(url, { cache: 'reload' }))
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)))
})

// The page asks a waiting worker to take over when the user chooses to reload.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName).map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.search = ''
  const appNavigation = request.mode === 'navigate' && (url.href === scope || url.href === shell)
  if (!appNavigation && !assetUrls.has(request.url)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      // Precache requests carry no Origin, but crossorigin asset loads do; hosts may send Vary: Origin.
      return (await cache.match(appNavigation ? shell : request, { ignoreVary: true })) ?? fetch(request)
    })(),
  )
})
