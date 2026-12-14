/**
 * Move classification labels — mirror of src/analysis/classifications.py
 * (the backend sends these French strings as-is). Keep both lists in sync.
 *
 * Each label also has a slug that names its colour (`--cls-<slug>` in
 * styles/theme.css) and its glyph (assets/classifications/<slug>.svg).
 */
export const Classification = {
  THEORY: 'Théorie',
  SUPER: 'Super coup',
  BEST: 'Meilleur coup',
  EXCELLENT: 'Excellent',
  GOOD: 'Bon coup',
  INACCURACY: 'Imprécision',
  MISTAKE: 'Erreur',
  BLUNDER: 'Grosse erreur',
  UNKNOWN: 'Inconnu', // no engine analysis (degraded mode)
} as const;

export type Classification = (typeof Classification)[keyof typeof Classification];

/** Every label a real analysis can produce, in display order (report breakdown). */
export const CLASSIFICATION_ORDER: Classification[] = [
  Classification.THEORY,
  Classification.SUPER,
  Classification.BEST,
  Classification.EXCELLENT,
  Classification.GOOD,
  Classification.INACCURACY,
  Classification.MISTAKE,
  Classification.BLUNDER,
];

export type ClassificationSlug =
  | 'theory' | 'brilliant' | 'super' | 'best' | 'excellent' | 'good'
  | 'inaccuracy' | 'mistake' | 'blunder' | 'unknown';

const SLUGS: Record<Classification, ClassificationSlug> = {
  [Classification.THEORY]: 'theory',
  [Classification.SUPER]: 'super',
  [Classification.BEST]: 'best',
  [Classification.EXCELLENT]: 'excellent',
  [Classification.GOOD]: 'good',
  [Classification.INACCURACY]: 'inaccuracy',
  [Classification.MISTAKE]: 'mistake',
  [Classification.BLUNDER]: 'blunder',
  [Classification.UNKNOWN]: 'unknown',
};

/** Label → slug ('unknown' for any label this list does not know). */
export function classificationSlug(classification: string): ClassificationSlug {
  return SLUGS[classification as Classification] ?? 'unknown';
}

/** Label → CSS colour, theme-aware (`var(--cls-…)`). */
export function getClassificationColor(classification: string): string {
  return `var(--cls-${classificationSlug(classification)})`;
}

/** Moves worth pointing at: marked on the eval chart, listed as key moments,
 *  counted under each player's accuracy. */
export const NOTABLE_CLASSIFICATIONS: Classification[] = [
  Classification.SUPER,
  Classification.INACCURACY,
  Classification.MISTAKE,
  Classification.BLUNDER,
];

/** The labels that count as errors (« aucune erreur » when a side has none). */
export const ERROR_CLASSIFICATIONS: Classification[] = [
  Classification.INACCURACY,
  Classification.MISTAKE,
  Classification.BLUNDER,
];

const NOUNS: Partial<Record<Classification, [singular: string, plural: string]>> = {
  [Classification.SUPER]: ['super coup', 'super coups'],
  [Classification.INACCURACY]: ['imprécision', 'imprécisions'],
  [Classification.MISTAKE]: ['erreur', 'erreurs'],
  [Classification.BLUNDER]: ['grosse erreur', 'grosses erreurs'],
};

/** « 1 super coup », « 2 imprécisions » (lower-case label as fallback). */
export function countLabel(classification: Classification, count: number): string {
  const nouns = NOUNS[classification];
  const noun = nouns ? nouns[count > 1 ? 1 : 0] : classification.toLowerCase();
  return `${count} ${noun}`;
}

/** An attempt with one of these labels solves a « find the move » exercise. */
export const SOLVED_CLASSIFICATIONS: Classification[] = [
  Classification.SUPER,
  Classification.BEST,
  Classification.EXCELLENT,
];
