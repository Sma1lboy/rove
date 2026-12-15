
import { loadFont as loadSans } from "@remotion/google-fonts/InstrumentSans"
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono"

loadSans("normal", { weights: ["400", "500", "600"], subsets: ["latin"] })
loadMono("normal", { weights: ["400", "700"], subsets: ["latin"] })

export const P = {
  canvas: "#FAF8F5",
  island: "#FFFDF9",
  ink: "#211C18",
  ink2: "#5F574F",
  hair: "#E6DFD5",
  accent: "#C46B48",
  accentText: "#A4532F",
  accentOnNight: "#E58F6B",
  greenText: "#2F7448",
  night: "#141413",
  paper: "#EFE9DF",
  paper2: "#B3AA9F",
} as const

export const SANS = '"Instrument Sans", system-ui, sans-serif'
export const MONO = '"JetBrains Mono", ui-monospace, monospace'

export const ENGINES = {
  builtIn: [
    ["Claude Code", "claude"],
    ["Codex", "codex"],
    ["GitHub Copilot", "copilot"],
    ["Kimi Code", "kimi"],
    ["Pi", "pi"],
    ["OMP", "omp"],
    ["IBM Bob", "bob"],
  ],
  catalog: [
    ["Gemini CLI", "gemini"],
    ["OpenCode", "opencode"],
    ["Cursor Agent", "cursor"],
    ["Grok CLI", "grok"],
    ["Droid", "droid"],
    ["Amp", "amp"],
    ["Devin", "devin"],
    ["Qoder CLI", "qodercli"],
    ["Cline", "cline"],
    ["Kiro CLI", "kiro"],
    ["Maki", "maki"],
    ["Antigravity", "antigravity"],
    ["Hermes", "hermes"],
    ["Kilo", "kilo"],
    ["MastraCode", "mastracode"],
    ["Qwen Code", "qwen"],
    ["CodeBuddy Code", "codebuddy"],
  ],
} as const

export const statement = (size: number): React.CSSProperties => ({
  fontFamily: SANS,
  fontWeight: 600,
  fontSize: size,
  letterSpacing: "-0.03em",
  lineHeight: 1.02,
  whiteSpace: "nowrap",
})

export const Wordmark: React.FC<{ size: number; ink: string; bracket: string; style?: React.CSSProperties }> = ({
  size,
  ink,
  bracket,
  style,
}) => (
  <div
    style={{
      fontFamily: MONO,
      fontWeight: 700,
      fontSize: size,
      letterSpacing: "0.02em",
      whiteSpace: "nowrap",
      color: ink,
      ...style,
    }}
  >
    <span style={{ color: bracket }}>[</span>
    {" rove "}
    <span style={{ color: bracket }}>]</span>
  </div>
)

export const Marked: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ position: "relative", padding: "0 0.1em" }}>
    <span style={{ position: "absolute", inset: "0.1em 0 0.02em 0", background: P.accent, borderRadius: "0.06em" }} />
    <span style={{ position: "relative" }}>{children}</span>
  </span>
)

export const Keycap: React.FC<{ children: React.ReactNode; mono?: boolean }> = ({ children, mono }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: 76,
      height: 76,
      padding: "0 20px",
      borderRadius: 18,
      background: "linear-gradient(180deg, #2b2724 0%, #1c1916 100%)",
      boxShadow: "inset 0 2px 0 rgba(255,255,255,.10), inset 0 -6px 0 rgba(0,0,0,.35), 0 14px 30px rgba(26,12,6,.35)",
      color: P.paper,
      fontFamily: mono ? MONO : SANS,
      fontWeight: mono ? 700 : 500,
      fontSize: mono ? 32 : 34,
      letterSpacing: mono ? 0 : "-0.02em",
    }}
  >
    {children}
  </span>
)

export const StripeWordmark: React.FC<{ height: number; color: string; style?: React.CSSProperties }> = ({
  height,
  color,
  style,
}) => (
  <svg viewBox="0 0 608 150" height={height} width={(height * 608) / 150} role="img" aria-label="Rove" style={style}>
    <path fill={color} d={STRIPE_WORDMARK_PATH} />
  </svg>
)

const STRIPE_WORDMARK_PATH =
  "M496 150 L540 150 L608 150 L608 140 L496 140ZM496 130 L608 130 L608 120 L540 120 L496 120ZM496 30 L540 30 L608 30 L608 20 L496 20ZM496 10 L608 10 L608 0 L540 0 L496 0ZM496 90 L540 90 L594 90 L594 80 L496 80ZM496 70 L594 70 L594 60 L540 60 L496 60ZM496 110 L540 110 L540 100 L496 100ZM496 50 L540 50 L540 40 L496 40ZM483 0 L437 0 L433.11 10 L479.11 10ZM475.21 20 L429.21 20 L425.32 30 L471.32 30ZM467.42 40 L421.42 40 L417.53 50 L463.53 50ZM459.63 60 L413.63 60 L409.74 70 L455.74 70ZM451.84 80 L405.84 80 L401.95 90 L447.95 90ZM444.05 100 L355.95 100 L359.84 110 L440.16 110ZM436.26 120 L363.74 120 L367.63 130 L432.37 130ZM428.47 140 L371.53 140 L375.42 150 L424.58 150ZM394.16 80 L348.16 80 L352.05 90 L398.05 90ZM386.37 60 L340.37 60 L344.26 70 L390.26 70ZM378.58 40 L332.58 40 L336.47 50 L382.47 50ZM370.79 20 L324.79 20 L328.68 30 L374.68 30ZM363 0 L317 0 L320.89 10 L366.89 10ZM305.2 60 L260.78 60 L260.81 60.17 L261.13 61.95 L261.39 63.8 L261.61 65.72 L261.78 67.72 L261.9 69.84 L261.91 70 L305.94 70 L305.79 66.4 L305.52 62.87ZM305.52 87.13 L305.79 83.6 L305.94 80 L261.91 80 L261.9 80.16 L261.78 82.28 L261.61 84.28 L261.39 86.2 L261.13 88.05 L260.81 89.83 L260.78 90 L305.2 90ZM302.61 47.39 L301.72 44.6 L300.72 41.88 L299.93 40 L251.23 40 L251.61 40.4 L252.55 41.49 L253.45 42.64 L254.31 43.83 L255.12 45.08 L255.89 46.37 L256.62 47.71 L257.31 49.1 L257.71 50 L303.33 50ZM300.72 108.12 L301.72 105.4 L302.61 102.61 L303.33 100 L257.71 100 L257.31 100.9 L256.62 102.29 L255.89 103.63 L255.12 104.92 L254.31 106.17 L253.45 107.36 L252.55 108.51 L251.61 109.6 L251.23 110 L299.93 110ZM294.23 29.52 L292.63 27.29 L290.94 25.13 L289.16 23.06 L287.28 21.07 L286.18 20 L163.82 20 L162.72 21.07 L160.84 23.06 L159.06 25.13 L157.37 27.29 L155.77 29.52 L155.46 30 L225 30 L294.54 30ZM155.77 120.48 L157.37 122.71 L159.06 124.87 L160.84 126.94 L162.72 128.93 L163.82 130 L286.18 130 L287.28 128.93 L289.16 126.94 L290.94 124.87 L292.63 122.71 L294.23 120.48 L294.54 120 L225 120 L155.46 120ZM271.62 9.52 L269.03 8.22 L266.36 7.02 L263.61 5.9 L260.76 4.89 L257.83 3.96 L254.81 3.14 L251.7 2.4 L248.48 1.77 L245.16 1.23 L241.7 0.79 L238.1 0.44 L234.28 0.2 L230.15 0.05 L225 0 L219.85 0.05 L215.72 0.2 L211.9 0.44 L208.3 0.79 L204.84 1.23 L201.52 1.77 L198.3 2.4 L195.19 3.14 L192.17 3.96 L189.24 4.89 L186.39 5.9 L183.64 7.02 L180.97 8.22 L178.38 9.52 L177.51 10 L272.49 10ZM178.38 140.48 L180.97 141.78 L183.64 142.98 L186.39 144.1 L189.24 145.11 L192.17 146.04 L195.19 146.86 L198.3 147.6 L201.52 148.23 L204.84 148.77 L208.3 149.21 L211.9 149.56 L215.72 149.8 L219.85 149.95 L225 150 L230.15 149.95 L234.28 149.8 L238.1 149.56 L241.7 149.21 L245.16 148.77 L248.48 148.23 L251.7 147.6 L254.81 146.86 L257.83 146.04 L260.76 145.11 L263.61 144.1 L266.36 142.98 L269.03 141.78 L271.62 140.48 L272.49 140 L177.51 140ZM149.28 41.88 L148.28 44.6 L147.39 47.39 L146.67 50 L192.29 50 L192.69 49.1 L193.38 47.71 L194.11 46.37 L194.88 45.08 L195.69 43.83 L196.55 42.64 L197.45 41.49 L198.39 40.4 L198.77 40 L150.07 40ZM147.39 102.61 L148.28 105.4 L149.28 108.12 L150.07 110 L198.77 110 L198.39 109.6 L197.45 108.51 L196.55 107.36 L195.69 106.17 L194.88 104.92 L194.11 103.63 L193.38 102.29 L192.69 100.9 L192.29 100 L146.67 100ZM144.48 62.87 L144.21 66.4 L144.06 70 L188.09 70 L188.1 69.84 L188.22 67.72 L188.39 65.72 L188.61 63.8 L188.87 61.95 L189.19 60.17 L189.22 60 L144.8 60ZM144.21 83.6 L144.48 87.13 L144.8 90 L189.22 90 L189.19 89.83 L188.87 88.05 L188.61 86.2 L188.39 84.28 L188.22 82.28 L188.1 80.16 L188.09 80 L144.06 80ZM82 150 L128 150 L124.44 140 L78.44 140ZM126.78 49.41 L126.86 48.53 L126.92 47.65 L126.97 46.77 L126.99 45.88 L127 45 L126.99 44.12 L126.97 43.23 L126.92 42.35 L126.86 41.47 L126.78 40.59 L126.72 40 L88.14 40 L88.17 40.09 L88.27 40.36 L88.35 40.65 L88.44 40.93 L88.51 41.21 L88.59 41.5 L88.65 41.79 L88.71 42.07 L88.77 42.36 L88.82 42.65 L88.86 42.94 L88.9 43.24 L88.93 43.53 L88.95 43.82 L88.97 44.12 L88.99 44.41 L89 44.71 L89 45 L89 45.29 L88.99 45.59 L88.97 45.88 L88.95 46.18 L88.93 46.47 L88.9 46.76 L88.86 47.06 L88.82 47.35 L88.77 47.64 L88.71 47.93 L88.65 48.21 L88.59 48.5 L88.51 48.79 L88.44 49.07 L88.35 49.35 L88.27 49.64 L88.17 49.91 L88.14 50 L126.72 50ZM124.22 29.42 L123.9 28.6 L123.57 27.78 L123.23 26.97 L122.87 26.16 L122.49 25.36 L122.1 24.57 L121.69 23.79 L121.26 23.01 L120.82 22.25 L120.37 21.49 L119.9 20.74 L119.42 20 L0 20 L0 30 L44 30 L74 30 L124.42 30ZM121.69 66.21 L122.1 65.43 L122.49 64.64 L122.87 63.84 L123.23 63.03 L123.57 62.22 L123.9 61.4 L124.22 60.58 L124.42 60 L74 60 L50 60 L44 60 L0 60 L0 70 L119.43 70 L119.9 69.26 L120.37 68.51 L120.82 67.75 L121.26 66.99ZM74.89 130 L120.89 130 L117.33 120 L71.33 120ZM67.78 110 L113.78 110 L110.22 100 L64.22 100ZM0 90 L44 90 L60.67 90 L106.67 90 L113.05 80 L0 80ZM109.86 9.66 L109.16 9.12 L108.45 8.59 L107.73 8.08 L107 7.58 L106.26 7.1 L105.51 6.63 L104.75 6.18 L103.99 5.74 L103.21 5.31 L102.43 4.9 L101.64 4.51 L100.84 4.13 L100.03 3.77 L99.22 3.43 L98.4 3.1 L97.58 2.78 L96.74 2.48 L95.91 2.2 L95.06 1.94 L94.21 1.69 L93.36 1.46 L92.51 1.24 L91.64 1.05 L90.78 0.86 L89.91 0.7 L89.04 0.55 L88.17 0.42 L87.29 0.31 L86.41 0.22 L85.53 0.14 L84.65 0.08 L83.77 0.03 L82.88 0.01 L82 0 L44 0 L0 0 L0 10 L110.28 10ZM0 50 L44 50 L44 40 L0 40ZM0 150 L44 150 L44 140 L0 140ZM0 130 L44 130 L44 120 L0 120ZM0 110 L44 110 L44 100 L0 100Z"
