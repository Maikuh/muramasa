import type { BrowserAmpOptions } from '../support/browser-amp.ts'

/** Pass to `page.addInitScript`. It runs in the page, so it can't use anything outside its own body. */
export function installAmp(options?: BrowserAmpOptions) {
  // A path the Vite dev server serves, kept in a variable so TypeScript doesn't resolve it.
  const mock = '/tests/support/browser-amp.ts'
  localStorage.setItem('muramasa.usb-setup-acknowledged.v1', 'true')
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    value: async () => {
      const { midiAccess } = (await import(/* @vite-ignore */ mock)) as typeof import('../support/browser-amp.ts')
      return midiAccess(options)
    },
  })
}
