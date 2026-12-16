export interface ProcessCrashRegistrar {
  install(onRejection: (reason: unknown) => void, onException: (err: Error) => void): void
  reset(): void
}

export function createProcessCrashRegistrar(): ProcessCrashRegistrar {
  let onRejection: ((reason: unknown) => void) | undefined
  let onException: ((err: Error) => void) | undefined
  return {
    install(rejectionHandler, exceptionHandler) {
      if (onRejection || onException) return
      onRejection = rejectionHandler
      onException = exceptionHandler
      process.on("unhandledRejection", onRejection)
      process.on("uncaughtException", onException)
    },
    reset() {
      if (onRejection) process.off("unhandledRejection", onRejection)
      if (onException) process.off("uncaughtException", onException)
      onRejection = undefined
      onException = undefined
    },
  }
}

export function describeUnknownError(err: unknown): string {
  try {
    return typeof err === "string" ? err : JSON.stringify(err)
  } catch {
    return String(err)
  }
}
