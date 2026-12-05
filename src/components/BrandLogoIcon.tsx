import React from 'react';
import {
  Activity,
  Building2,
  ClipboardList,
  Compass,
  Layers,
  ShieldCheck,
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

export const BrandLogoIcon: React.FC<BrandLogoIconProps> = ({
  iconId,
  accentColor,
  size = 'md',
  className = '',
}) => {
  const boxClass =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : size === 'lg'
      ? 'w-11 h-11 rounded-2xl'
      : 'w-9 h-9 rounded-xl';
  const iconClass =
    size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-6 h-6' : 'w-4.5 h-4.5';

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
        return <Building2 className={iconClass} aria-hidden="true" />;
      case 'shield':
      default:
        return <ShieldCheck className={iconClass} aria-hidden="true" />;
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
