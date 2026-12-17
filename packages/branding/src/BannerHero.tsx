import { loadFont } from "@remotion/google-fonts/IBMPlexSans"
import { AbsoluteFill, Img, staticFile } from "remotion"
import engines from "./banner/landing-engines.json"
import { P } from "./promo/promo-theme"

const { fontFamily } = loadFont("normal", { weights: ["400", "500", "700"], subsets: ["latin"] })

export const BANNER_HERO = { width: 1600, height: 500 } as const
const SHOWN = 7
const TILE = 15
const GAP = 1.5
const FLOWER: React.CSSProperties = {
  position: "absolute",
  right: -120,
  top: -90,
  width: TILE * 46,
  height: TILE * 46,
  mixBlendMode: "multiply",
  filter: "brightness(1.05)",
  background: "#fff",
}
const LAYER: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" }

export const BannerHero: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: P.canvas, color: P.ink, fontFamily }}>
    <div style={FLOWER}>
      <Img src={staticFile("promo/hero-peony.webp")} style={{ ...LAYER, filter: "blur(30px)" }} />
      <Img
        src={staticFile("promo/hero-peony.webp")}
        style={{ ...LAYER, maskImage: "linear-gradient(90deg, transparent 6%, #000 36%)" }}
      />
      <div style={{ ...LAYER, maskImage: "linear-gradient(90deg, transparent 54%, #000 72%)" }}>
        <Img src={staticFile("promo/hero-peony-pixels.png")} style={LAYER} />
        <div
          style={{
            ...LAYER,
            backgroundImage: `linear-gradient(90deg, #fff ${GAP}px, transparent ${GAP}px), linear-gradient(#fff ${GAP}px, transparent ${GAP}px)`,
            backgroundSize: `${TILE}px ${TILE}px`,
          }}
        />
      </div>
    </div>
    <Img
      src={staticFile("promo/rove-wordmark.svg")}
      style={{ position: "absolute", left: 98, top: 44, width: 182, height: 45 }}
    />
    <div
      style={{
        position: "absolute",
        left: 96,
        top: 116,
        fontSize: 86,
        lineHeight: 1.04,
        letterSpacing: "-0.03em",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ fontWeight: 700 }}>One workspace</span>
      <br />
      <span style={{ fontWeight: 400, color: "#3B342E" }}>for every coding agent.</span>
    </div>
    <div
      style={{ position: "absolute", left: 100, top: 318, width: 860, fontSize: 25, lineHeight: 1.4, color: P.ink2 }}
    >
      One agent splits a job and hands the parts to Claude Code, Codex, Antigravity and others. All in your terminal.
    </div>
    <div style={{ position: "absolute", left: 100, top: 420, display: "flex", gap: 30, alignItems: "center" }}>
      {engines.slice(0, SHOWN).map((engine) => (
        <span
          key={engine.name}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 9,
            fontSize: 20,
            fontWeight: 500,
            whiteSpace: "nowrap",
          }}
        >
          <span
            style={{ width: 24, height: 24, display: "inline-flex" }}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the landing page's own inline SVG marks
            dangerouslySetInnerHTML={{ __html: engine.svg.replace("<svg ", '<svg width="24" height="24" ') }}
          />
          {engine.name}
        </span>
      ))}
    </div>
  </AbsoluteFill>
)
