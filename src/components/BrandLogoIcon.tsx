import React, { useId } from 'react';
import {
  Activity,
  Building2,
  ClipboardList,
  Compass,
  Layers,
  Wrench,
  Zap,
} from 'lucide-react';
import type { BrandIconId } from '../utils/appearance';

interface BrandLogoIconProps {
  iconId: BrandIconId;
  accentColor?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BLUE_SHIELD_SVG_BODY = (uid = 'bs') => `
  <defs>
    <linearGradient id="${uid}-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#f1f6fd"/>
      <stop offset="100%" stop-color="#e0ecf9"/>
    </linearGradient>
    <linearGradient id="${uid}-shield" x1="15%" y1="90%" x2="88%" y2="10%">
      <stop offset="0%" stop-color="#143a78"/>
      <stop offset="52%" stop-color="#0284c7"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
    <linearGradient id="${uid}-inner" x1="20%" y1="10%" x2="80%" y2="95%">
      <stop offset="0%" stop-color="#f8fbff"/>
      <stop offset="100%" stop-color="#dbeafe"/>
    </linearGradient>
    <linearGradient id="${uid}-arrow" x1="15%" y1="85%" x2="85%" y2="15%">
      <stop offset="0%" stop-color="#17386e"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <linearGradient id="${uid}-check" x1="10%" y1="75%" x2="95%" y2="10%">
      <stop offset="0%" stop-color="#1e40af"/>
      <stop offset="55%" stop-color="#0284c7"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
    <linearGradient id="${uid}-orbit" x1="8%" y1="60%" x2="94%" y2="35%">
      <stop offset="0%" stop-color="#1e3a8a"/>
      <stop offset="50%" stop-color="#0284c7"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#${uid}-bg)"/>
  <!-- Outer Blue Shield -->
  <path d="M32 7.5L51 15.2v14.8c0 12.2-8.2 21.4-19 25.5C21.2 51.4 13 42.2 13 30V15.2L32 7.5z"
        fill="url(#${uid}-inner)" stroke="url(#${uid}-shield)" stroke-width="3.6" stroke-linejoin="round"/>
  <!-- Inner Shield Rim Highlight -->
  <path d="M32 11.4L47.3 17.6v12.1c0 10.2-6.7 18-15.3 21.5-8.6-3.5-15.3-11.3-15.3-21.5V17.6L32 11.4z"
        fill="none" stroke="#93c5fd" stroke-opacity="0.55" stroke-width="1.2" stroke-linejoin="round"/>
  <!-- Upward Curved Arrow inside Shield -->
  <path d="M18.6 42.8c1.1-8.5 5.4-14.8 11.6-17.8l-2.6-2.4 9.2-1.9-2.2 9.1-2.5-2.3c-4.8 2.4-7.9 7.4-8.8 14.3z"
        fill="url(#${uid}-arrow)"/>
  <!-- Prominent Checkmark extending past top-right rim -->
  <path d="M22.2 31.2l7.1 7.6c6.6-9.8 14.8-18.8 24.4-24.8-7.8 8.3-15.8 19.3-22.2 30.8-.7 1.2-2.3 1.4-3.2.4l-9.2-9.8c-.8-.9-.7-2.3.2-3.1.9-.9 2.2-.8 2.9-.1z"
        fill="url(#${uid}-check)" stroke="#ffffff" stroke-width="0.6" stroke-linejoin="round"/>
  <!-- Orbit Curve wrapping lower shield -->
  <path d="M10.2 38.2c2.8 10.2 14.8 13.7 28.4 9.1 8.5-2.9 14.5-8.2 15.6-14.6-2.4 5.1-8.5 9.1-16.5 11.2-12.5 3.3-22.4.7-25.2-7.3z"
        fill="url(#${uid}-orbit)"/>
`;

export const BrandLogoIcon: React.FC<BrandLogoIconProps> = ({
  iconId,
  accentColor,
  size = 'md',
  className = '',
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const uid = `brand-shield-${reactId || 'id'}`;
  const boxClass =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : size === 'lg'
      ? 'w-11 h-11 rounded-2xl'
      : 'w-9 h-9 rounded-xl';
  const iconClass =
    size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-6 h-6' : 'w-4.5 h-4.5';

  if (iconId === 'shield' || !iconId) {
    return (
      <span
        data-testid="brand-logo-blue-shield"
        className={`inline-flex items-center justify-center shrink-0 shadow-sm overflow-hidden border border-sky-300/60 dark:border-sky-400/35 bg-white transition-transform ${boxClass} ${className}`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          className="w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="60%" stopColor="#f1f6fd" />
              <stop offset="100%" stopColor="#e0ecf9" />
            </linearGradient>
            <linearGradient id={`${uid}-shield`} x1="15%" y1="90%" x2="88%" y2="10%">
              <stop offset="0%" stopColor="#143a78" />
              <stop offset="52%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id={`${uid}-inner`} x1="20%" y1="10%" x2="80%" y2="95%">
              <stop offset="0%" stopColor="#f8fbff" />
              <stop offset="100%" stopColor="#dbeafe" />
            </linearGradient>
            <linearGradient id={`${uid}-arrow`} x1="15%" y1="85%" x2="85%" y2="15%">
              <stop offset="0%" stopColor="#17386e" />
              <stop offset="100%" stopColor="#0284c7" />
            </linearGradient>
            <linearGradient id={`${uid}-check`} x1="10%" y1="75%" x2="95%" y2="10%">
              <stop offset="0%" stopColor="#1e40af" />
              <stop offset="55%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id={`${uid}-orbit`} x1="8%" y1="60%" x2="94%" y2="35%">
              <stop offset="0%" stopColor="#1e3a8a" />
              <stop offset="50%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="14" fill={`url(#${uid}-bg)`} />
          <path
            d="M32 7.5L51 15.2v14.8c0 12.2-8.2 21.4-19 25.5C21.2 51.4 13 42.2 13 30V15.2L32 7.5z"
            fill={`url(#${uid}-inner)`}
            stroke={`url(#${uid}-shield)`}
            strokeWidth="3.6"
            strokeLinejoin="round"
          />
          <path
            d="M32 11.4L47.3 17.6v12.1c0 10.2-6.7 18-15.3 21.5-8.6-3.5-15.3-11.3-15.3-21.5V17.6L32 11.4z"
            fill="none"
            stroke="#93c5fd"
            strokeOpacity="0.55"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M18.6 42.8c1.1-8.5 5.4-14.8 11.6-17.8l-2.6-2.4 9.2-1.9-2.2 9.1-2.5-2.3c-4.8 2.4-7.9 7.4-8.8 14.3z"
            fill={`url(#${uid}-arrow)`}
          />
          <path
            d="M22.2 31.2l7.1 7.6c6.6-9.8 14.8-18.8 24.4-24.8-7.8 8.3-15.8 19.3-22.2 30.8-.7 1.2-2.3 1.4-3.2.4l-9.2-9.8c-.8-.9-.7-2.3.2-3.1.9-.9 2.2-.8 2.9-.1z"
            fill={`url(#${uid}-check)`}
            stroke="#ffffff"
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
          <path
            d="M10.2 38.2c2.8 10.2 14.8 13.7 28.4 9.1 8.5-2.9 14.5-8.2 15.6-14.6-2.4 5.1-8.5 9.1-16.5 11.2-12.5 3.3-22.4.7-25.2-7.3z"
            fill={`url(#${uid}-orbit)`}
          />
        </svg>
      </span>
    );
  }

  const renderGlyph = () => {
    switch (iconId) {
      case 'activity':
        return <Activity className={iconClass} aria-hidden="true" />;
      case 'clipboard':
        return <ClipboardList className={iconClass} aria-hidden="true" />;
      case 'layers':
        return <Layers className={iconClass} aria-hidden="true" />;
      case 'zap':
        return <Zap className={iconClass} aria-hidden="true" />;
      case 'compass':
        return <Compass className={iconClass} aria-hidden="true" />;
      case 'wrench':
        return <Wrench className={iconClass} aria-hidden="true" />;
      case 'building':
      default:
        return <Building2 className={iconClass} aria-hidden="true" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 text-white shadow-sm transition-transform ${boxClass} ${className}`}
      style={{
        background: accentColor
          ? `linear-gradient(135deg, ${accentColor}, var(--app-accent-strong, ${accentColor}))`
          : 'linear-gradient(135deg, var(--app-accent, #0ea5e9), var(--app-accent-strong, #0284c7))',
      }}
    >
      {renderGlyph()}
    </span>
  );
};
