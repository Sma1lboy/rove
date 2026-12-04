import { AbsoluteFill } from "remotion"
import { MONO, Marked, P, SANS, Wordmark, statement } from "./promo-theme"

const TONE = { muted: P.ink2, warning: "#8F6510", success: P.greenText, info: "#2F6FA8" } as const
type Tone = keyof typeof TONE

const WELL = "#F3EEE6"
const OCTOCAT =
  "M5.315 2.1c.791 -.113 1.9 .145 3.333 .966l.272 .161l.16 .1l.397 -.083a13.3 13.3 0 0 1 4.59 -.08l.456 .08l.396 .083l.161 -.1c1.385 -.84 2.487 -1.17 3.322 -1.148l.164 .008l.147 .017l.076 .014l.05 .011l.144 .047a1 1 0 0 1 .53 .514a5.2 5.2 0 0 1 .397 2.91l-.047 .267l-.046 .196l.123 .163c.574 .795 .93 1.728 1.03 2.707l.023 .295l.007 .272c0 3.855 -1.659 5.883 -4.644 6.68l-.245 .061l-.132 .029l.014 .161l.008 .157l.004 .365l-.002 .213l-.003 3.834a1 1 0 0 1 -.883 .993l-.117 .007h-6a1 1 0 0 1 -.993 -.883l-.007 -.117v-.734c-1.818 .26 -3.03 -.424 -4.11 -1.878l-.535 -.766c-.28 -.396 -.455 -.579 -.589 -.644l-.048 -.019a1 1 0 0 1 .564 -1.918c.642 .188 1.074 .568 1.57 1.239l.538 .769c.76 1.079 1.36 1.459 2.609 1.191l.001 -.678l-.018 -.168a5.03 5.03 0 0 1 -.021 -.824l.017 -.185l.019 -.12l-.108 -.024c-2.976 -.71 -4.703 -2.573 -4.875 -6.139l-.01 -.31l-.004 -.292a5.6 5.6 0 0 1 .908 -3.051l.152 -.222l.122 -.163l-.045 -.196a5.2 5.2 0 0 1 .145 -2.642l.1 -.282l.106 -.253a1 1 0 0 1 .529 -.514l.144 -.047l.154 -.03z"

interface Item {
  n: number
  title: string
  who: string
  note?: [string, Tone]
  session?: [string, boolean]
  dispatch?: boolean
}

const COLUMNS: readonly [string, Item[]][] = [
  [
    "Issue · to dispatch",
    [
      { n: 412, title: "Search misses archived sessions", who: "mira · 2h", dispatch: true },
      { n: 409, title: "Keyboard covers the composer", who: "jo · 1d", dispatch: true },
    ],
  ],
  [
    "Issue · in progress",
    [
      { n: 405, title: "The rail forgets its width", who: "sam · 3h", session: ["#405 rail width", true] },
      { n: 398, title: "Export a session as Markdown", who: "mira · 2d", session: ["#398 export markdown", false] },
    ],
  ],
  [
    "PR · needs work",
    [
      { n: 414, title: "Draw the board's first frame sooner", who: "jo · 40m", note: ["checks failing", "warning"], session: ["#391 first frame", true] },
      { n: 410, title: "Voice input for the composer", who: "sam · 1d", note: ["draft", "muted"] },
    ],
  ],
  [
    "PR · ready to merge",
    [
      { n: 413, title: "Retry a failed push once", who: "mira · 1h", note: ["approved", "success"], session: ["#402 retry push", false] },
      { n: 411, title: "A dark theme for the docs", who: "jo · 5h", note: ["checks passing", "success"] },
    ],
  ],
]

const Chrome: React.FC<{ title: string }> = ({ title }) => (
  <div
    style={{
      height: 42,
      display: "flex",
      alignItems: "center",
      gap: 8,
      padding: "0 16px",
      background: "#EFE9E0",
      borderBottom: `1px solid ${P.hair}`,
    }}
  >
    {[0, 1, 2].map((i) => (
      <span key={i} style={{ width: 12, height: 12, borderRadius: "50%", background: "#D9D0C4" }} />
    ))}
    <span style={{ flex: 1, textAlign: "center", marginRight: 52, fontFamily: SANS, fontSize: 15, color: P.ink2 }}>
      {title}
    </span>
  </div>
)

const window: React.CSSProperties = {
  position: "absolute",
  borderRadius: 20,
  overflow: "hidden",
  background: P.island,
  boxShadow: "0 28px 64px rgba(60,30,16,.13), 0 0 0 1px rgba(60,30,16,.10)",
}

const label: React.CSSProperties = {
  position: "absolute",
  fontFamily: MONO,
  fontSize: 15,
  fontWeight: 700,
  color: P.accentText,
}

const Chip: React.FC<{ tone: Tone; children: React.ReactNode }> = ({ tone, children }) => (
  <span
    style={{
      padding: "1px 8px",
      borderRadius: 6,
      border: `1px solid ${tone === "muted" ? P.hair : TONE[tone]}`,
      color: TONE[tone],
      whiteSpace: "nowrap",
    }}
  >
    {children}
  </span>
)

const BoardButton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ padding: "2px 12px", borderRadius: 7, border: `1px solid ${P.hair}`, background: P.island, color: P.ink }}>
    {children}
  </span>
)

const Card: React.FC<{ item: Item }> = ({ item }) => (
  <div
    style={{
      height: 120,
      boxSizing: "border-box",
      padding: "11px 13px",
      borderRadius: 10,
      border: `1px solid ${P.hair}`,
      background: P.island,
      display: "flex",
      flexDirection: "column",
      gap: 7,
    }}
  >
    <div style={{ fontFamily: SANS, fontSize: 17, fontWeight: 500, lineHeight: "22px", color: P.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {item.title}
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
      <Chip tone="muted">#{item.n}</Chip>
      {item.note ? <Chip tone={item.note[1]}>{item.note[0]}</Chip> : null}
      <span style={{ color: P.ink2 }}>{item.who}</span>
    </div>
    <div style={{ marginTop: "auto", display: "flex" }}>
      {item.dispatch ? <BoardButton>Dispatch</BoardButton> : null}
      {item.session ? (
        <span style={{ color: TONE.info }}>
          {item.session[1] ? "●" : "○"} {item.session[0]}
        </span>
      ) : null}
    </div>
  </div>
)

const Board: React.FC = () => (
  <div style={{ padding: "18px 22px 22px", fontFamily: MONO, fontSize: 14, lineHeight: "22px" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
      <svg width={30} height={30} viewBox="0 0 64 64" role="img" aria-label="GitHub Flow">
        <rect width={64} height={64} rx={14} fill={P.night} />
        <path d="M13 15h-6v34h6M51 15h6v34h-6" fill="none" stroke={P.accentOnNight} strokeWidth={4} strokeLinecap="square" />
        <path transform="translate(15.2 15.2) scale(1.4)" fill={P.paper} d={OCTOCAT} />
      </svg>
      <span style={{ fontFamily: SANS, fontSize: 19, fontWeight: 600, color: P.ink }}>acme/shop</span>
      <BoardButton>Refresh</BoardButton>
      <BoardButton>Change repo</BoardButton>
    </div>
    <div style={{ display: "flex", gap: 14 }}>
      {COLUMNS.map(([title, items]) => (
        <div
          key={title}
          style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 12, background: WELL, display: "flex", flexDirection: "column", gap: 10 }}
        >
          <div style={{ display: "flex", gap: 8, fontWeight: 700, color: P.ink }}>
            {title}
            <span style={{ fontWeight: 400, color: P.ink2 }}>{items.length}</span>
          </div>
          {items.map((item) => (
            <Card key={item.n} item={item} />
          ))}
        </div>
      ))}
    </div>
  </div>
)

const dot = <span style={{ color: P.greenText }}>●</span>

const Ask: React.FC = () => (
  <div style={{ padding: "16px 22px 18px", fontFamily: MONO, fontSize: 15, lineHeight: "27px", color: P.ink, whiteSpace: "pre" }}>
    <div style={{ fontWeight: 700 }}>
      <span style={{ color: P.accentText }}>{">"}</span> make a board of this repo's issues
    </div>
    <div style={{ fontWeight: 700 }}>{"  "}and PRs, by the step each is at</div>
    <div style={{ height: 10 }} />
    <div style={{ color: P.ink2 }}>{dot} wrote github-flow/mod.mjs</div>
    <div style={{ color: P.ink2 }}>{dot} rove plugin link ./github-flow</div>
    <div>GitHub Flow is in the rail.</div>
  </div>
)

export const PromoPlugins: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: P.canvas, color: P.ink }}>
    <div style={{ ...statement(104), position: "absolute", left: 96, top: 70 }}>
      Make it{" "}
      <span style={{ color: P.island }}>
        <Marked>yours.</Marked>
      </span>
    </div>
    <div
      style={{
        position: "absolute",
        left: 100,
        top: 196,
        width: 800,
        fontFamily: SANS,
        fontSize: 30,
        lineHeight: 1.3,
      }}
    >
      Ask your agent for the panel you are missing. It writes a mod, and the terminal and the browser both show it.
    </div>

    <div style={{ ...label, left: 1012, top: 62 }}>You ask</div>
    <div style={{ ...window, left: 1010, top: 92, width: 494 }}>
      <Chrome title="your agent" />
      <Ask />
    </div>

    <div style={{ ...label, left: 98, top: 318 }}>You get</div>
    <div style={{ ...window, left: 96, top: 348, width: 1408 }}>
      <Chrome title="Rove · GitHub Flow" />
      <Board />
    </div>

    <Wordmark size={30} ink={P.ink} bracket={P.accent} style={{ position: "absolute", right: 98, bottom: 44 }} />
  </AbsoluteFill>
)
