import React, { useState } from 'react';
import { Menu, X, Cloud, ArrowRight } from 'lucide-react';

interface NavbarProps {
  onSignIn: () => void;
  onGetStarted: () => void;
  activeSection: string;
}

const NAV_ITEMS = [
  { id: 'hero', label: 'Home' },
  { id: 'story-compression', label: 'Technology' },
  { id: 'algorithms', label: 'Features' },
  { id: 'story-upload', label: 'How It Works' },
  { id: 'dashboard-preview', label: 'About' },
];

export const Navbar: React.FC<NavbarProps> = ({
  onSignIn,
  onGetStarted,
  activeSection,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  function scrollToSection(id: string) {
    setMobileOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <header className="sv-nav-wrap">
      <nav className="sv-nav" aria-label="Primary navigation">
        <button
          type="button"
          className="sv-nav-brand"
          onClick={() => scrollToSection('hero')}
        >
          <span className="sv-nav-logo">
            <Cloud size={17} strokeWidth={2.4} />
          </span>
          <span className="sv-nav-wordmark">SmartVault</span>
        </button>

        <div className="sv-nav-links" role="menubar">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={`sv-nav-link ${activeSection === item.id ? 'is-active' : ''}`}
              onClick={() => scrollToSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="sv-nav-actions">
          <button type="button" className="sv-btn-ghost" onClick={onSignIn}>
            Sign In
          </button>
          <button type="button" className="sv-btn-primary" onClick={onGetStarted}>
            Get Started <ArrowRight size={15} />
          </button>
        </div>

        <button
          type="button"
          className="sv-nav-toggle"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </nav>

      {mobileOpen && (
        <div className="sv-nav-mobile" role="menu">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`sv-nav-mobile-link ${activeSection === item.id ? 'is-active' : ''}`}
              onClick={() => scrollToSection(item.id)}
            >
              {item.label}
            </button>
          ))}
          <div className="sv-nav-mobile-actions">
            <button type="button" className="sv-btn-ghost" onClick={() => { setMobileOpen(false); onSignIn(); }}>
              Sign In
            </button>
            <button type="button" className="sv-btn-primary" onClick={() => { setMobileOpen(false); onGetStarted(); }}>
              Get Started <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
