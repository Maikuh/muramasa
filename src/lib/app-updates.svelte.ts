/** Service worker registration for offline use and app updates. */
export class AppUpdates {
  offlineReady = $state(false)
  waitingWorker = $state<ServiceWorker>()

  /** Registers the worker and returns a cleanup function. */
  start = () => {
    if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
    const workerUrl = new URL('service-worker.js', document.baseURI)
    let registration: ServiceWorkerRegistration | undefined
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration?.update().catch(() => {})
    }
    void navigator.serviceWorker
      .register(workerUrl)
      .then((registered) => {
        registration = registered
        this.#watchForUpdate(registered)
        return navigator.serviceWorker.ready
      })
      .then(async (ready) => {
        // Offline reloads need the worker to control this page, which can lag behind activation.
        if (!navigator.serviceWorker.controller) {
          await new Promise((resolve) =>
            navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
          )
        }
        this.offlineReady = ready.scope === new URL('./', workerUrl).href
      })
      .catch(() => {
        this.offlineReady = false
      })
    document.addEventListener('visibilitychange', checkForUpdate)
    return () => document.removeEventListener('visibilitychange', checkForUpdate)
  }

  install = () => {
    const worker = this.waitingWorker
    if (!worker) return
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    worker.postMessage('skip-waiting')
  }

  #watchForUpdate(registration: ServiceWorkerRegistration) {
    // Only a worker that waits behind an active one is an update. The first install is not.
    const offer = () => {
      if (registration.waiting && navigator.serviceWorker.controller) this.waitingWorker = registration.waiting
    }
    offer()
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offer)
    })
  }
}
