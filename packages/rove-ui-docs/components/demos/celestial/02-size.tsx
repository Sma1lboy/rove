import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"

export default function CelestialSize() {
  return (
    <>
      <CelestialPlate scene="comet" className="w-40" />
      <CelestialPlate scene="comet" className="w-64" />
    </>
  )
}
