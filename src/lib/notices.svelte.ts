export type NoticeArea = 'amp' | 'live-sets' | 'backup'
export type NoticeKind = 'status' | 'success' | 'warning' | 'error'

export interface Alert {
  key: string
  kind: 'warning' | 'error'
  message: string
}

export interface ToastMessage {
  id: number
  message: string
}

/** `key` names the task, so a later report about the same task replaces its alert. */
export type Report = (key: string, kind: NoticeKind, message: string) => void

const toastLimit = 3

/** The key for writes that replace a whole stored memory, wherever they start. */
export const memoryWriteKey = (slot: number) => `write:${slot}`

export class Notices {
  status = $state.raw<{ area: NoticeArea; message: string }>()
  /** Problems that stay until the user dismisses them or the same task reports again. */
  alerts = $state.raw<Alert[]>([])
  toasts = $state.raw<ToastMessage[]>([])
  #nextToast = 0

  /** Returns a reporter whose status lines appear next to that part of the app while it is on screen. */
  reporter =
    (area: NoticeArea): Report =>
    (key, kind, message) => {
      this.clear(key)
      if (kind === 'status') {
        this.status = { area, message }
        return
      }
      if (this.status?.area === area) this.status = undefined
      if (kind === 'success') this.toasts = [...this.toasts, { id: this.#nextToast++, message }].slice(-toastLimit)
      else this.alerts = [...this.alerts, { key, kind, message }]
    }

  statusIn(area: NoticeArea) {
    return this.status?.area === area ? this.status.message : ''
  }

  clear(...keys: string[]) {
    if (this.alerts.some(({ key }) => keys.includes(key)))
      this.alerts = this.alerts.filter(({ key }) => !keys.includes(key))
  }

  clearStatus() {
    this.status = undefined
  }

  dismissToast(id: number) {
    this.toasts = this.toasts.filter((toast) => toast.id !== id)
  }
}
