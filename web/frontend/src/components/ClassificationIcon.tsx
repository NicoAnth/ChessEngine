/**
 * Move-quality glyph of the Caissa identity (book, !, star, checks, ?!, ?, ??).
 * The SVG files in assets/classifications/ are used as CSS masks, so the glyph
 * takes `currentColor`: by default the classification colour (--cls-<slug>).
 */
import type { CSSProperties } from 'react';
import { classificationSlug, type ClassificationSlug } from '../lib/classifications';
import theory from '../assets/classifications/theory.svg';
import brilliant from '../assets/classifications/brilliant.svg';
import superMove from '../assets/classifications/super.svg';
import best from '../assets/classifications/best.svg';
import excellent from '../assets/classifications/excellent.svg';
import good from '../assets/classifications/good.svg';
import inaccuracy from '../assets/classifications/inaccuracy.svg';
import mistake from '../assets/classifications/mistake.svg';
import blunder from '../assets/classifications/blunder.svg';

const GLYPHS: Record<Exclude<ClassificationSlug, 'unknown'>, string> = {
  theory,
  brilliant, // « !! »: drawn, but the classifier does not produce « Coup brillant » yet
  super: superMove,
  best,
  excellent,
  good,
  inaccuracy,
  mistake,
  blunder,
};

type Props = {
  classification: string;
  size?: number;
  /** Override the classification colour (e.g. 'currentColor' to inherit). */
  color?: string;
  className?: string;
  style?: CSSProperties;
};

export default function ClassificationIcon({ classification, size = 16, color, className, style }: Props) {
  const slug = classificationSlug(classification);
  if (slug === 'unknown') return null;
  const mask = `url("${GLYPHS[slug]}")`;
  return (
    <span
      aria-hidden="true"
      className={className ? `cls-icon ${className}` : 'cls-icon'}
      style={{
        width: size,
        height: size,
        color: color ?? `var(--cls-${slug})`,
        maskImage: mask,
        WebkitMaskImage: mask,
        ...style,
      }}
    />
  );
}
