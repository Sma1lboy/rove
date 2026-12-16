import { roveAppOf } from "rove-bridge/protocol"

const IPHONE_MODELS: Record<string, string> = {
  "iPhone14,4": "iPhone 13 mini",
  "iPhone14,5": "iPhone 13",
  "iPhone14,2": "iPhone 13 Pro",
  "iPhone14,3": "iPhone 13 Pro Max",
  "iPhone14,6": "iPhone SE",
  "iPhone14,7": "iPhone 14",
  "iPhone14,8": "iPhone 14 Plus",
  "iPhone15,2": "iPhone 14 Pro",
  "iPhone15,3": "iPhone 14 Pro Max",
  "iPhone15,4": "iPhone 15",
  "iPhone15,5": "iPhone 15 Plus",
  "iPhone16,1": "iPhone 15 Pro",
  "iPhone16,2": "iPhone 15 Pro Max",
  "iPhone17,3": "iPhone 16",
  "iPhone17,4": "iPhone 16 Plus",
  "iPhone17,1": "iPhone 16 Pro",
  "iPhone17,2": "iPhone 16 Pro Max",
  "iPhone17,5": "iPhone 16e",
  "iPhone18,3": "iPhone 17",
  "iPhone18,1": "iPhone 17 Pro",
  "iPhone18,2": "iPhone 17 Pro Max",
  "iPhone18,4": "iPhone Air",
}

export function phoneLabel(userAgent: string | undefined): string | null {
  if (!userAgent) return null
  const app = roveAppOf(userAgent)
  const ios = /\b(iPhone|iPad)\b.*? OS (\d+)_(\d+)/.exec(userAgent)
  if (ios) {
    const model = app ? (IPHONE_MODELS[app.model] ?? app.model) : ios[1]
    const os = `${ios[1] === "iPad" ? "iPadOS" : "iOS"} ${app?.os ?? `${ios[2]}.${ios[3]}`}`
    return app ? `${model} · ${os} · Rove app` : `${model} · ${os}`
  }
  const android = /Android (\d+(?:\.\d+)?)/.exec(userAgent)
  return android ? `Android ${android[1]}` : null
}
