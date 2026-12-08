import React from "react";

interface IconProps {
  className?: string;
  size?: number;
}

/** Gold coin: a plain disc with an inner ring, no letter, no gloss. */
export const CoinIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    className={className}
    role="img"
    aria-label="Coins"
  >
    <circle cx="8" cy="8" r="7" fill="#f4c13a" />
    <circle cx="8" cy="8" r="4.6" fill="none" stroke="#a56d08" strokeWidth="1.2" />
    <rect x="7.2" y="5.6" width="1.6" height="4.8" rx="0.8" fill="#a56d08" />
  </svg>
);

/** Gem: a cut stone outline in aqua. */
export const GemIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    className={className}
    role="img"
    aria-label="PokéGems"
  >
    <path d="M4 2.5h8l2.5 3.7L8 14 1.5 6.2 4 2.5Z" fill="#3cc9c4" />
    <path d="M1.5 6.2h13M5.6 6.2 8 14l2.4-7.8M4 2.5l1.6 3.7M12 2.5l-1.6 3.7" fill="none" stroke="#0f6f75" strokeWidth="0.9" strokeLinejoin="round" />
  </svg>
);

/** Poké Ball in a single flat colour for the top half. Used for box tiers. */
export const BallIcon: React.FC<IconProps & { color?: string }> = ({
  className = "",
  size = 20,
  color = "#e8412f",
}) => (
  <svg width={size} height={size} viewBox="0 0 20 20" className={className} aria-hidden="true">
    <circle cx="10" cy="10" r="8.5" fill="#f4f7fb" stroke="#10263d" strokeWidth="1.4" />
    <path d="M1.5 10a8.5 8.5 0 0 1 17 0Z" fill={color} stroke="#10263d" strokeWidth="1.4" strokeLinejoin="round" />
    <circle cx="10" cy="10" r="2.6" fill="#f4f7fb" stroke="#10263d" strokeWidth="1.4" />
  </svg>
);
