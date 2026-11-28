import { ClosingSection } from '#/site/landing/ClosingSection'
import { ConcurrencySection } from '#/site/landing/ConcurrencySection'
import { FaqSection } from '#/site/landing/FaqSection'
import { FeatureTour } from '#/site/landing/FeatureTour'
import { FrameworksSection } from '#/site/landing/FrameworksSection'
import { HeroSection } from '#/site/landing/HeroSection'
import { MetricsRibbon } from '#/site/landing/MetricsRibbon'
import { ParitySection } from '#/site/landing/ParitySection'
import { StationsSection } from '#/site/landing/StationsSection'

export function HomePage() {
  return (
    <div>
      <HeroSection />
      <MetricsRibbon />
      <FeatureTour />
      <ConcurrencySection />
      <ParitySection />
      <FrameworksSection />
      <StationsSection />
      <FaqSection />
      <ClosingSection />
    </div>
  )
}
