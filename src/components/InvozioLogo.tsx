import React from 'react';

interface InvozioLogoProps {
  className?: string;
  height?: number | string;
  light?: boolean;
}

export const InvozioLogo: React.FC<InvozioLogoProps> = ({ 
  className = '', 
  height = '100%',
  light = false
}) => {
  const textColor = light ? '#ffffff' : '#04143a';
  const subtitleColor = light ? '#cbd5e1' : '#1e293b';
  const leftLineColor = light ? '#60a5fa' : '#0066ff';
  const rightLineColor = light ? '#38bdf8' : '#00d4ef';
  
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      viewBox="0 0 540 130" 
      style={{ height, width: 'auto' }} 
      className={className}
    >
      <defs>
        {/* Document Border Gradient (Royal Blue to Deep Blue to Cyan at fold) */}
        <linearGradient id="invDocBorderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0047e1" />
          <stop offset="40%" stopColor="#002bb3" />
          <stop offset="85%" stopColor="#0055ff" />
          <stop offset="100%" stopColor="#00d2ff" />
        </linearGradient>

        {/* Top Dog-ear Fold Gradient */}
        <linearGradient id="invCyanFoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00e5ff" />
          <stop offset="100%" stopColor="#00b4d8" />
        </linearGradient>

        {/* Cyan to Blue Arrow & Swoop Gradient */}
        <linearGradient id="invCyanArrowGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#00d8f6" />
          <stop offset="100%" stopColor="#00c2ee" />
        </linearGradient>

        {/* Right Bar Chart Column Gradient */}
        <linearGradient id="invBar3Grad" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#0077f5" />
          <stop offset="100%" stopColor="#00c8f5" />
        </linearGradient>

        {/* 'Z' Letter Vibrant Blue Gradient */}
        <linearGradient id="invZLetterGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#004cd8" />
          <stop offset="60%" stopColor="#006aff" />
          <stop offset="100%" stopColor="#0099ff" />
        </linearGradient>

        {/* 'O' Checkmark Ring Gradient */}
        <linearGradient id="invORingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00bed6" />
          <stop offset="50%" stopColor="#00d6ee" />
          <stop offset="100%" stopColor="#00e8fa" />
        </linearGradient>
      </defs>

      {/* ==================== LEFT EMBLEM / DOCUMENT ICON ==================== */}
      <g transform="translate(15, 10)">
        {/* White Document Background */}
        <path 
          d="M 26 6 L 72 6 L 100 34 L 100 94 A 14 14 0 0 1 86 108 L 26 108 A 14 14 0 0 1 12 94 L 12 20 A 14 14 0 0 1 26 6 Z" 
          fill="#ffffff" 
        />
        
        {/* Outer Document Frame Stroke */}
        <path 
          d="M 26 6 L 72 6 L 100 34 L 100 94 A 14 14 0 0 1 86 108 L 26 108 A 14 14 0 0 1 12 94 L 12 20 A 14 14 0 0 1 26 6 Z" 
          fill="none" 
          stroke="url(#invDocBorderGrad)" 
          strokeWidth="6" 
          strokeLinecap="round" 
          strokeLinejoin="round" 
        />

        {/* Top-Right Page Corner Fold */}
        <path 
          d="M 72 6 L 72 28 A 6 6 0 0 0 78 34 L 100 34 Z" 
          fill="url(#invCyanFoldGrad)" 
        />

        {/* Top Lowercase 'i' symbol */}
        {/* Cyan dot */}
        <circle cx="46" cy="25" r="6" fill="#00c8f2" />
        {/* Blue serif body */}
        <path 
          d="M 38 35 L 54 35 L 54 39 L 49 39 L 49 55 L 54 55 L 54 59 L 38 59 L 38 55 L 43 55 L 43 39 L 38 39 Z" 
          fill="#023ebc" 
        />

        {/* Supporting horizontal rounded lines */}
        <line x1="26" y1="67" x2="64" y2="67" stroke="#9bbfe8" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="26" y1="76" x2="46" y2="76" stroke="#9bbfe8" strokeWidth="4.5" strokeLinecap="round" />

        {/* Rising 3 Growth Bar Columns */}
        <rect x="56" y="83" width="9.5" height="19" rx="2.5" fill="#004cd6" />
        <rect x="69" y="70" width="9.5" height="32" rx="2.5" fill="#006ef0" />
        <rect x="82" y="55" width="9.5" height="47" rx="2.5" fill="url(#invBar3Grad)" />

        {/* Dynamic Growth Swoop Arrow */}
        <path 
          d="M 26 92 C 44 90 66 80 89 59" 
          fill="none" 
          stroke="url(#invCyanArrowGrad)" 
          strokeWidth="4" 
          strokeLinecap="round" 
        />
        <polygon points="78,63 92,57 89,71" fill="#00c8f2" />
      </g>

      {/* ==================== MAIN WORDMARK: INVOZIO ==================== */}
      <g transform="translate(138, 76)">
        {/* Letters "Invo" */}
        <text 
          x="0" 
          y="0" 
          fontFamily="Montserrat, Outfit, system-ui, -apple-system, sans-serif" 
          fontSize="68" 
          fontWeight="900" 
          fill={textColor}
          letterSpacing="-1.5"
        >
          Invo
        </text>

        {/* Letter "z" with vibrant blue gradient */}
        <text 
          x="148" 
          y="0" 
          fontFamily="Montserrat, Outfit, system-ui, -apple-system, sans-serif" 
          fontSize="68" 
          fontWeight="900" 
          fill="url(#invZLetterGrad)"
          letterSpacing="-1.5"
        >
          z
        </text>

        {/* Letter "i" (navy stem with vibrant cyan dot) */}
        <rect x="192" y="-46" width="13" height="46" rx="3.5" fill={textColor} />
        <circle cx="198.5" cy="-60" r="7.5" fill="#00d5ee" />

        {/* Letter "o" stylized as Verification Badge with Checkmark */}
        <g transform="translate(238, -23)">
          {/* Outer Cyan/Teal Ring */}
          <circle cx="0" cy="0" r="21.5" fill="none" stroke="url(#invORingGrad)" strokeWidth="6.5" />
          
          {/* Inner Blue Checkmark */}
          <path 
            d="M -7.5 1 L -2 6.5 L 8.5 -5" 
            fill="none" 
            stroke="#0055f2" 
            strokeWidth="5" 
            strokeLinecap="round" 
            strokeLinejoin="round" 
          />
        </g>
      </g>

      {/* ==================== CORPORATE SUBTITLE WITH DIVIDER ACCENTS ==================== */}
      <g transform="translate(138, 108)">
        {/* Left Blue Horizontal Line */}
        <line x1="2" y1="-5" x2="28" y2="-5" stroke={leftLineColor} strokeWidth="3" strokeLinecap="round" />

        {/* Tagline Text */}
        <text 
          x="35" 
          y="0" 
          fontFamily="Montserrat, Outfit, system-ui, -apple-system, sans-serif" 
          fontSize="15" 
          fontWeight="600"
          fill={subtitleColor} 
          letterSpacing="0.4"
        >
          Your Business Billing Partner
        </text>

        {/* Right Cyan Horizontal Line */}
        <line x1="243" y1="-5" x2="269" y2="-5" stroke={rightLineColor} strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
};
