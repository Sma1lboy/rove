import { Composition } from "remotion"
import { BannerCaret } from "./BannerCaret"
import { BANNER_HERO, BannerHero } from "./BannerHero"
import { BANNER } from "./banner/primitives"
import { DocsDetachSurvives } from "./docs/DocsDetachSurvives"
import { DocsFanOut } from "./docs/DocsFanOut"
import { DocsTaskModel } from "./docs/DocsTaskModel"
import { RoveLife } from "./life/RoveLife"
import { LIFE } from "./life/timeline"
import { PromoDetach } from "./promo/PromoDetach"
import { PromoEngines } from "./promo/PromoEngines"
import { PromoPlugins } from "./promo/PromoPlugins"
import { PromoSocial } from "./promo/PromoSocial"
import { PromoSurfacesHero } from "./promo/PromoSurfacesHero"
import { TypedFilm } from "./typed/TypedFilm"
import { TYPED } from "./typed/timeline"

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="banner-hero"
        component={BannerHero}
        durationInFrames={1}
        fps={30}
        width={BANNER_HERO.width}
        height={BANNER_HERO.height}
      />
      <Composition
        id="bracket-chip"
        component={BannerCaret}
        durationInFrames={BANNER.durationInFrames}
        fps={BANNER.fps}
        width={BANNER.width}
        height={BANNER.height}
      />
      <Composition id="rove-life" component={RoveLife} {...LIFE} />
      <Composition id="rove-life-cyanotype" component={RoveLife} {...LIFE} defaultProps={{ theme: "cyanotype" }} />
      <Composition id="rove-typed" component={TypedFilm} {...TYPED} defaultProps={{ lang: "en" as const }} />
      <Composition id="rove-typed-zh" component={TypedFilm} {...TYPED} defaultProps={{ lang: "zh" as const }} />
      <Composition id="docs-fan-out" component={DocsFanOut} durationInFrames={1} fps={30} width={1600} height={900} />
      <Composition
        id="docs-task-model"
        component={DocsTaskModel}
        durationInFrames={1}
        fps={30}
        width={1600}
        height={900}
      />
      <Composition
        id="docs-detach-survives"
        component={DocsDetachSurvives}
        durationInFrames={1}
        fps={30}
        width={1600}
        height={900}
      />
      <Composition id="promo-social" component={PromoSocial} durationInFrames={1} fps={30} width={1280} height={640} />
      <Composition
        id="promo-engines"
        component={PromoEngines}
        durationInFrames={1}
        fps={30}
        width={1600}
        height={900}
      />
      <Composition
        id="promo-plugins"
        component={PromoPlugins}
        durationInFrames={1}
        fps={30}
        width={1600}
        height={900}
      />
      <Composition id="promo-detach" component={PromoDetach} durationInFrames={1} fps={30} width={1600} height={900} />
      <Composition
        id="promo-surfaces"
        component={PromoSurfacesHero}
        durationInFrames={1}
        fps={30}
        width={1600}
        height={1000}
      />
    </>
  )
}
