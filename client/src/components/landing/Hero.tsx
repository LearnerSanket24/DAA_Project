import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ChevronDown, Compass } from 'lucide-react';

interface HeroProps {
  onGetStarted: () => void;
  onExplore: () => void;
  reducedMotion: boolean;
}

export const Hero: React.FC<HeroProps> = ({
  onGetStarted,
  onExplore,
  reducedMotion,
}) => {
  return (
    <section id="hero" className="sv-hero">
      <motion.div
        className="sv-hero-card"
        initial={reducedMotion ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="sv-eyebrow">
          <span className="sv-eyebrow-dot" aria-hidden="true" />
          INTELLIGENT CLOUD INFRASTRUCTURE
        </div>

        <h1 className="sv-hero-title">
          Store Smarter.
          <br />
          Compress More.
        </h1>

        <p className="sv-hero-desc">
          Experience intelligent cloud storage powered by advanced lossless compression
          algorithms. Store, organize and retrieve your files without compromising their
          original quality.
        </p>

        <div className="sv-hero-cta">
          <button
            type="button"
            className="sv-btn-primary sv-btn-lg"
            onClick={onGetStarted}
          >
            Get Started Free <ArrowRight size={17} />
          </button>
          <button
            type="button"
            className="sv-btn-secondary sv-btn-lg"
            onClick={onExplore}
          >
            <Compass size={17} /> Explore SmartVault
          </button>
        </div>
      </motion.div>

      <motion.a
        href="#story-upload"
        className="sv-scroll-indicator"
        aria-label="Scroll to explore SmartVault Digital City"
        onClick={(e) => {
          e.preventDefault();
          onExplore();
        }}
        animate={reducedMotion ? undefined : { y: [0, 6, 0] }}
        transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }}
      >
        <span>Scroll to tour</span>
        <ChevronDown size={15} />
      </motion.a>
    </section>
  );
};
