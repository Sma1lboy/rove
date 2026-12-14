import { CelestialPlate, type CelestialScene } from "@sma1lboy/rove-ui/celestial.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

const SCENES = [
  { value: "orbit", label: "Orbit" },
  { value: "rings", label: "Rings" },
  { value: "comet", label: "Comet" },
] as const

export default function CelestialSceneExample() {
  const [scene, setScene] = useState<CelestialScene>("rings")
  return (
    <div className="flex flex-col items-center gap-3">
      <Segmented label="Scene" value={scene} picks={SCENES} onPick={setScene} />
      <CelestialPlate scene={scene} />
    </div>
  )
}
