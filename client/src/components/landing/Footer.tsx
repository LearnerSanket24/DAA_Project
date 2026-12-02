import React from 'react';
import { Cloud } from 'lucide-react';

interface FooterProps {
  onSignIn: () => void;
  onGetStarted: () => void;
}

export const Footer: React.FC<FooterProps> = ({ onSignIn, onGetStarted }) => {
  return (
    <footer className="sv-footer">
      <div className="sv-footer-inner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="sv-nav-logo" aria-hidden="true">
            <Cloud size={16} />
          </span>
          <div>
            <strong style={{ color: '#102A43' }}>SmartVault</strong>
            <div style={{ fontSize: '0.8rem' }}>
              Intelligent Cloud Storage &amp; Lossless Compression Platform • DAA Project
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <a href="#hero" style={{ color: '#334E68', textDecoration: 'none', fontSize: '0.86rem' }}>
            Home
          </a>
          <a href="#algorithms" style={{ color: '#334E68', textDecoration: 'none', fontSize: '0.86rem' }}>
            Algorithms
          </a>
          <a href="#dashboard-preview" style={{ color: '#334E68', textDecoration: 'none', fontSize: '0.86rem' }}>
            Workspace
          </a>
          <button type="button" className="sv-btn-ghost" onClick={onSignIn}>
            Sign In
          </button>
          <button type="button" className="sv-btn-primary" onClick={onGetStarted}>
            Get Started
          </button>
        </div>
      </div>
    </footer>
  );
};
