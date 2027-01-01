import { GRAY_MIDPOINT, TINT, parseHex, tintRamp } from "bloub-tint"
const tinted = (url: string, hex: string) => Promise.resolve(`${url}#tint=${hex.replace("#", "")}`)
export { GRAY_MIDPOINT, TINT, parseHex, tintRamp, tinted }
