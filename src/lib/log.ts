let debugEnabled = true

/** Tests turn debug output off so it doesn't bury their results. */
export function setDebugLogging(enabled: boolean) {
  debugEnabled = enabled
}

/** Debug lines share an `[area]` prefix; browsers show them only at the Verbose console level. */
export function logger(area: string) {
  return {
    debug(message: string) {
      if (debugEnabled) console.debug(`[${area}] ${message}`)
    },
  }
}
