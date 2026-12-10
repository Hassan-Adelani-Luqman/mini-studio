interface BrandMarkProps {
  size?: number;
  className?: string;
}

/** Mini Studio's mark: three waveform bars in a rounded tile (same artwork as the favicon). */
export function BrandMark({ size = 22, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="#F4F4F6" />
      <rect x="8.5" y="11" width="3.5" height="10" rx="1.75" fill="#0A0A0C" />
      <rect x="14.25" y="7" width="3.5" height="18" rx="1.75" fill="#0A0A0C" />
      <rect x="20" y="13" width="3.5" height="6" rx="1.75" fill="#0A0A0C" />
    </svg>
  );
}
