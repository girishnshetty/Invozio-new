import React from 'react';

interface BilloraLogoProps {
  className?: string;
  height?: number | string;
  light?: boolean;
}

export const BilloraLogo: React.FC<BilloraLogoProps> = ({ 
  className = '', 
  height = '100%',
  light = false
}) => {
  const textColor = light ? '#ffffff' : '#0a1a44';
  const subtitleColor = light ? '#e2e8f0' : '#334155';
  
  return (
    <svg 
      xmlns="http://www.w3.org/2000/svg" 
      viewBox="0 0 440 120" 
      style={{ height, width: 'auto' }} 
      className={className}
    >
      <defs>
        <linearGradient id="blueGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0a3c8e" />
          <stop offset="100%" stopColor="#256cd8" />
        </linearGradient>
        <linearGradient id="greenArrow" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#04b486" />
          <stop offset="100%" stopColor="#0dc798" />
        </linearGradient>
      </defs>
      
      {/* B Shape Background */}
      <g transform="translate(10, 10)">
        <path d="M 0 0 L 35 0 C 65 0 85 10 85 30 C 85 45 70 50 60 50 C 80 52 100 65 100 85 C 100 110 75 120 40 120 L 0 120 Z" fill="url(#blueGrad)" />
        
        {/* Document Cutout */}
        <path d="M 10 20 L 45 20 L 60 35 L 60 85 L 10 85 Z" fill="#ffffff" />
        <path d="M 45 20 L 45 35 L 60 35 Z" fill="#b0c4de" />
        
        {/* Document Lines */}
        <rect x="20" y="40" width="30" height="4" fill="#0a3c8e" rx="2" />
        <rect x="20" y="50" width="25" height="4" fill="#0a3c8e" rx="2" />
        <rect x="20" y="60" width="20" height="4" fill="#0a3c8e" rx="2" />
        
        {/* Dollar Sign */}
        <text x="20" y="80" fontFamily="sans-serif" fontSize="16" fontWeight="bold" fill="#04b486">$</text>
        
        {/* Bar Chart inside document area starting from bottom */}
        <rect x="35" y="70" width="6" height="15" fill="#e2e8f0" rx="1" />
        <rect x="45" y="60" width="6" height="25" fill="#e2e8f0" rx="1" />
        <rect x="55" y="50" width="6" height="35" fill="#e2e8f0" rx="1" />
        
        {/* Swoosh Green Arrow */}
        <path d="M 0 110 C 30 110 50 100 70 85 C 80 75 90 60 95 45 L 85 45 L 100 30 L 105 50 L 95 50 C 90 65 80 80 65 95 C 45 110 25 118 0 118 Z" fill="url(#greenArrow)" />
      </g>
      
      {/* Logos Text */}
      <text x="130" y="70" fontFamily="sans-serif" fontSize="56" fontWeight="800" fill={textColor}>Billora</text>
      
      {/* Green dot on 'i' (replacing the standard dot) */}
      <circle cx="188" cy="30" r="5" fill="#04b486" />

      {/* Subtitle */}
      <g transform="translate(255, 96)">
        <text x="0" y="0" fontFamily="sans-serif" fontSize="14" fill={subtitleColor} textAnchor="middle">Your Business Billing Partner</text>
        <path d="M -130 -4 L -115 -4" stroke="#04b486" strokeWidth="1.5" />
        <path d="M 115 -4 L 130 -4" stroke="#04b486" strokeWidth="1.5" />
      </g>
    </svg>
  );
};
