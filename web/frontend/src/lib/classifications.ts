/**
 * Move classification labels — mirror of src/analysis/classifications.py
 * (the backend sends these French strings as-is). Keep both lists in sync.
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
  Classification.BEST,
  Classification.EXCELLENT,
  Classification.GOOD,
  Classification.THEORY,
  Classification.SUPER,
  Classification.INACCURACY,
  Classification.MISTAKE,
  Classification.BLUNDER,
];

const CLASSIFICATION_COLORS: Record<string, string> = {
  [Classification.THEORY]: '#A78BFA',
  [Classification.SUPER]: '#00E5FF',
  [Classification.BEST]: '#3BD97B',
  [Classification.EXCELLENT]: '#6BE29B',
  [Classification.GOOD]: '#8EF0B5',
  [Classification.INACCURACY]: '#F7C76E',
  [Classification.MISTAKE]: '#FF6B6B',
  [Classification.BLUNDER]: '#F44336',
};

/** Classification → hex color (unknown labels fall back to the muted text color). */
export function getClassificationColor(classification: string): string {
  return CLASSIFICATION_COLORS[classification] ?? 'var(--text-muted)';
}

const CLASSIFICATION_LABELS: Record<string, string> = {
  [Classification.THEORY]: 'Book',
  [Classification.SUPER]: 'Super',
  [Classification.BEST]: 'Best',
  [Classification.EXCELLENT]: 'Excellent',
  [Classification.GOOD]: 'Good',
  [Classification.INACCURACY]: 'Inaccuracy',
  [Classification.MISTAKE]: 'Mistake',
  [Classification.BLUNDER]: 'Blunder',
};

/** Classification → short English label for fallback badges. */
export function getClassificationLabel(classification: string): string {
  return CLASSIFICATION_LABELS[classification] ?? classification;
}
