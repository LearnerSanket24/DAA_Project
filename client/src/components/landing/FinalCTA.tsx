import React from 'react';
import { ArrowRight } from 'lucide-react';

interface FinalCTAProps {
  onStartUsing: () => void;
}

export const FinalCTA: React.FC<FinalCTAProps> = ({ onStartUsing }) => {
  return (
    <div id="story-cta" className="sv-chapter align-center">
      <div className="sv-chapter-panel">
        <div className="sv-chapter-step">06 • READY FOR DEPLOYMENT</div>
        <h2 className="sv-chapter-title">A smarter home for every file.</h2>
        <p className="sv-chapter-body">
          Upload documents, datasets, archives, and source code to a private vault engineered with
          lossless C++17 compression, deduplication, and algorithmic version control.
        </p>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button
            type="button"
            className="sv-btn-primary sv-btn-lg"
            onClick={onStartUsing}
          >
            Start Using SmartVault <ArrowRight size={17} />
          </button>
        </div>
      </div>
    </div>
  );
};
