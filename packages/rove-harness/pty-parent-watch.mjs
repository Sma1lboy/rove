
export function processAlive(pid, kill = process.kill) {
  try {
    kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === "EPERM"
  }
}

export function watchParent({
  onGone,
  parentPid = process.ppid,
  currentPpid = () => process.ppid,
  isAlive = processAlive,
  intervalMs = 2000,
}) {
  const timer = setInterval(() => {
    if (currentPpid() === parentPid && isAlive(parentPid)) return
    clearInterval(timer)
    onGone()
  }, intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
