import { AbsoluteFill, Img, staticFile } from "remotion"
import { Marked, P, SANS, Wordmark, statement } from "./promo-theme"

const shot = (name: string) => staticFile(`promo/surfaces-${name}.png`)
const SCREEN = "#141413"
const PANEL = "#1a1917"
const SIDEBAR_SHARE = 680 / 2320
const BACK = "0 18px 36px rgba(10,6,4,.30), 0 0 0 1px rgba(255,255,255,.08)"
const MID = "0 36px 70px rgba(10,6,4,.55), 0 0 0 1px rgba(255,255,255,.16)"
const FRONT = "0 50px 90px rgba(10,6,4,.65), 0 14px 28px rgba(10,6,4,.40)"

export const PromoSurfacesHero: React.FC = () => (
  <AbsoluteFill style={{ background: `linear-gradient(180deg, #211e1b 0%, ${P.night} 70%)` }}>

    <div style={{ ...statement(84), position: "absolute", left: 96, top: 66, color: P.paper }}>
      Open it{" "}
      <span style={{ color: P.island }}>
        <Marked>anywhere.</Marked>
      </span>
    </div>
    <div style={{ position: "absolute", left: 100, top: 172, fontFamily: SANS, fontSize: 28, lineHeight: 1.3, color: P.paper2 }}>
      Your terminal, the desktop app, your phone. The same sessions, live on all of them.
    </div>
    <Wordmark size={30} ink={P.paper} bracket={P.accent} style={{ position: "absolute", right: 98, top: 92 }} />

    <div style={{ position: "absolute", left: 380, top: 280, width: 1320, borderRadius: 12, overflow: "hidden", boxShadow: BACK }}>
      <Img src={shot("desktop")} style={{ display: "block", width: "100%" }} />
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(8,5,4,.12) 0%, rgba(8,5,4,.30) 100%)" }} />
    </div>

    <div style={{ position: "absolute", left: 40, top: 470, width: 760, borderRadius: 12, overflow: "hidden", background: SCREEN, boxShadow: `${MID}` }}>
      <div style={{ position: "relative", height: 30, background: `linear-gradient(90deg, ${PANEL} 0 ${SIDEBAR_SHARE * 100}%, ${SCREEN} ${SIDEBAR_SHARE * 100}% 100%)`, display: "flex", alignItems: "center", gap: 8, padding: "0 12px" }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <span key={c} style={{ width: 12, height: 12, borderRadius: "50%", background: c }} />
        ))}
        <span style={{ position: "absolute", left: 0, right: 0, textAlign: "center", fontFamily: SANS, fontSize: 13, fontWeight: 600, color: "#d6d3ce" }}>rove</span>
      </div>
      <Img src={shot("tui")} style={{ display: "block", width: "100%" }} />
    </div>

    <div
      style={{ position: "absolute", left: 1210, top: 360, width: 320, padding: 10, boxSizing: "border-box", borderRadius: 46, background: "#1f1d1a", boxShadow: `${FRONT}, inset 0 0 0 1.5px #4a443d` }}
    >
      <div style={{ borderRadius: 37, overflow: "hidden", background: SCREEN }}>
        <div
          style={{ position: "relative", height: 40, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 28px 0", fontFamily: SANS, fontSize: 13, fontWeight: 600, color: P.paper }}
        >
          9:41
          <span style={{ position: "absolute", left: "50%", top: 11, width: 70, height: 20, marginLeft: -35, borderRadius: 10, background: "#000" }} />
          <span style={{ width: 22, height: 11, padding: 1.5, boxSizing: "border-box", borderRadius: 3.5, border: "1px solid rgba(239,233,223,.5)" }}>
            <span style={{ display: "block", width: "75%", height: "100%", borderRadius: 1.5, background: P.paper }} />
          </span>
        </div>
        <Img src={shot("phone")} style={{ display: "block", width: "100%" }} />
        <div style={{ height: 22, display: "flex", justifyContent: "center", alignItems: "center" }}>
          <span style={{ width: 92, height: 4, borderRadius: 2, background: "rgba(239,233,223,.6)" }} />
        </div>
      </div>
    </div>
  </AbsoluteFill>
)
