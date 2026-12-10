/** Service worker registration for offline use and app updates. */
export class AppUpdates {
  offlineReady = $state(false)
  waitingWorker = $state<ServiceWorker>()
  #touched = false
  #activating = false

  /** Registers the worker and returns a cleanup function. */
  start = () => {
    if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
    const workerUrl = new URL('service-worker.js', document.baseURI)
    let registration: ServiceWorkerRegistration | undefined
    const markTouched = () => {
      this.#touched = true
    }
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
    for (const type of ['pointerdown', 'keydown'])
      window.addEventListener(type, markTouched, { capture: true, once: true })
    return () => {
      document.removeEventListener('visibilitychange', checkForUpdate)
      for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, markTouched, { capture: true })
    }
  }

  install = () => {
    if (this.waitingWorker) this.#activate(this.waitingWorker)
  }

  #activate(worker: ServiceWorker) {
    if (this.#activating) return
    this.#activating = true
    // Another tab may have activated this worker already, so no controllerchange would follow.
    if (worker.state === 'activated' || navigator.serviceWorker.controller === worker) {
      window.location.reload()
      return
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    worker.postMessage('skip-waiting')
  }

  #watchForUpdate(registration: ServiceWorkerRegistration) {
    // Only a worker that waits behind an active one is an update. The first install is not.
    const offer = () => {
      const worker = registration.waiting
      if (!worker || !navigator.serviceWorker.controller) return
      // A normal refresh still runs the old build, so swap before the user starts work; amp access needs a click.
      if (this.#touched) this.waitingWorker = worker
      else this.#activate(worker)
    }
    offer()
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offer)
    })
  }
}
