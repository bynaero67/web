import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  getBannerPresetStyle,
  hexToRgba,
  type ProfileCustomization,
} from '../../lib/profileCustomization';
import { cn } from '../../lib/designSystem';

interface ProfileBannerProps {
  customization: ProfileCustomization;
  heightOverride?: number;
  draggable?: boolean;
  onOffsetChange?: (x: number, y: number) => void;
  className?: string;
}

export function ProfileBanner({
  customization: c,
  heightOverride,
  draggable = false,
  onOffsetChange,
  className,
}: ProfileBannerProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; w: number; h: number } | null>(null);

  const useCustomImage = c.bannerPreset === 'custom' && Boolean(c.customBannerUrl) && !imgFailed;
  useEffect(() => {
    setImgFailed(false);
  }, [c.customBannerUrl]);

  const height = heightOverride ?? c.bannerHeight;
  const preset = getBannerPresetStyle(c.bannerPreset);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggable || !onOffsetChange || !useCustomImage) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: c.bannerOffsetX,
      origY: c.bannerOffsetY,
      w: Math.max(100, rect.width),
      h: Math.max(80, rect.height),
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !onOffsetChange) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const nextX = Math.max(0, Math.min(100, dragRef.current.origX - (dx / dragRef.current.w) * 100));
    const nextY = Math.max(0, Math.min(100, dragRef.current.origY - (dy / dragRef.current.h) * 100));
    onOffsetChange(Number(nextX.toFixed(1)), Number(nextY.toFixed(1)));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    setIsDragging(false);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={cn(
        'relative w-full overflow-hidden select-none',
        c.bannerRounded && 'rounded-2xl',
        draggable && useCustomImage && (isDragging ? 'cursor-grabbing' : 'cursor-grab'),
        className
      )}
      style={{ height }}
    >
      {useCustomImage ? (
        <img
          src={c.customBannerUrl!}
          alt="Profile banner"
          draggable={false}
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{
            objectPosition: `${c.bannerOffsetX}% ${c.bannerOffsetY}%`,
            transform: `scale(${c.bannerZoom})`,
            transformOrigin: `${c.bannerOffsetX}% ${c.bannerOffsetY}%`,
            filter: c.bannerBlur > 0 ? `blur(${c.bannerBlur}px)` : undefined,
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 w-full h-full"
          style={{
            background: preset.background,
            backgroundSize: preset.backgroundSize,
            filter: c.bannerBlur > 0 ? `blur(${c.bannerBlur}px)` : undefined,
            transform: c.bannerBlur > 0 ? 'scale(1.08)' : undefined,
          }}
        />
      )}

      {c.bannerOverlayOpacity > 0 && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundColor: hexToRgba('#08090B', c.bannerOverlayOpacity),
          }}
        />
      )}

      {/* Subtle bottom fade into the dark card surface */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'linear-gradient(180deg, rgba(11, 11, 13, 0.06) 0%, rgba(11, 11, 13, 0.72) 100%)',
        }}
      />
    </div>
  );
}
