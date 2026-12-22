import React, { useState } from 'react';
import pathfinderSymbol from '../assets/images/pathfinder_symbol_1797836384803.jpg';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'w-7 h-7 rounded-md',
  md: 'w-8 h-8 rounded-lg',
  lg: 'w-10 h-10 rounded-xl',
};

export function BrandMark({ size = 'md', className = '' }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      className={`inline-flex items-center justify-center bg-white border border-slate-200 overflow-hidden shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      {imgFailed ? (
        <svg viewBox="0 0 32 32" className="w-5 h-5" aria-hidden="true">
          <path d="M9 26c0-5 3-8 7-10" stroke="#0F172A" strokeWidth="3" strokeLinecap="round" fill="none" />
          <path d="M12 15l11-8-4 13-2.5-3.5L12 15z" fill="#2563EB" />
          <circle cx="24" cy="6" r="1.5" fill="#2563EB" />
        </svg>
      ) : (
        <img
          src={pathfinderSymbol}
          alt="PathFinder AI symbol"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-0.5"
        />
      )}
    </span>
  );
}
