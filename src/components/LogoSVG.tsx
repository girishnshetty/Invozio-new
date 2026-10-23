import React from 'react';
import { InvozioLogo } from './InvozioLogo';

interface LogoProps {
  className?: string; // Optional class applied to the outer container
  light?: boolean;    // If true, the main brand text will be rendered in white
  height?: number | string; // Custom graphic height constraint if needed
  variant?: 'ledger' | 'customize' | 'auto';
  logoUrl?: string;   // Optional custom corporate brand logo URL
}

export const Logo: React.FC<LogoProps> = ({ 
  className = '', 
  light = false, 
  height,
  variant = 'auto',
  logoUrl
}) => {
  const activeHeight = height || '100%';

  return (
    <div className={`flex items-center justify-center select-none text-center flex-shrink-0 ${className}`}>
      {logoUrl ? (
        <img
          src={logoUrl}
          alt="Invozio"
          style={{ height: activeHeight, width: 'auto', objectFit: 'contain' }}
          className="max-h-full mx-auto"
          referrerPolicy="no-referrer"
        />
      ) : (
        <InvozioLogo height={activeHeight} light={light} />
      )}
    </div>
  );
};
