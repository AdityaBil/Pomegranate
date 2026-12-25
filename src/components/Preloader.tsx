import { CROWN_BAND, CROWN_BODY } from './Crown';

export function Preloader({ hidden }: { hidden: boolean }) {
  return (
    <div className={`preloader ${hidden ? 'is-hidden' : ''}`} role="status" aria-live="polite" aria-label="Loading Anaar">
      <div className="preloader__inner">
        <svg className="preloader__crown" viewBox="0 0 140 76" aria-hidden="true">
          <defs>
            <linearGradient id="pre-gold" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f8e7c2" />
              <stop offset="0.55" stopColor="#d6b26e" />
              <stop offset="1" stopColor="#9e7439" />
            </linearGradient>
            <radialGradient id="pre-ruby" cx="0.4" cy="0.32" r="0.75">
              <stop offset="0" stopColor="#ff7b8b" />
              <stop offset="0.45" stopColor="#d51530" />
              <stop offset="1" stopColor="#5e0a16" />
            </radialGradient>
            <filter id="pre-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3.4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <g filter="url(#pre-glow)" fill="none" stroke="url(#pre-gold)" strokeLinejoin="round" strokeLinecap="round">
            <path className="preloader__draw preloader__draw--body" d={CROWN_BODY} pathLength={1} strokeWidth="1.5" />
            <path className="preloader__draw preloader__draw--band" d={CROWN_BAND} pathLength={1} strokeWidth="1.5" />
            <circle className="preloader__dot" cx="70" cy="5.2" r="2.6" fill="url(#pre-ruby)" stroke="none" />
            <circle className="preloader__dot preloader__dot--d2" cx="70" cy="60.3" r="4.2" fill="url(#pre-ruby)" stroke="none" />
          </g>
        </svg>
        <div className="preloader__title">Anaar</div>
        <div className="preloader__meta">
          <span>Punica granatum</span>
          <span className="preloader__rule">
            <i />
          </span>
          <span>Opening the studio</span>
        </div>
      </div>
    </div>
  );
}
