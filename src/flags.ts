// Heat-risk flags for people. One vocabulary for household members and contacts.

export const HEAT_FLAGS = [
  'elderly',
  'infant',
  'pregnant',
  'chronic',
  'medication',
  'mobility',
  'outdoor-work',
  'lives-alone',
] as const;

export type HeatFlag = (typeof HEAT_FLAGS)[number];

export const FLAG_LABELS: Record<HeatFlag, string> = {
  elderly: 'older adult',
  infant: 'baby or small child',
  pregnant: 'pregnancy',
  chronic: 'chronic illness',
  medication: 'heat-sensitive medicine',
  mobility: 'mobility limits',
  'outdoor-work': 'outdoor work',
  'lives-alone': 'lives alone',
};

export const FLAG_NOTES: Record<HeatFlag, string> = {
  elderly: 'Watch for confusion and dizziness. Check twice today.',
  infant: 'Breastfeed more often. Never cover the pram. Cool baths help.',
  pregnant: 'Take care with long standing.',
  chronic: 'Keep medicines cool. Follow care plans.',
  medication: 'Some medicines raise heat risk. Ask a pharmacist.',
  mobility: 'Plan help for movement. Keep aids in the cool room.',
  'outdoor-work': 'Shift tasks before 10:00. Take shade breaks.',
  'lives-alone': 'Call on schedule. Confirm a helper can visit.',
};

export function isHeatFlag(s: string): s is HeatFlag {
  return (HEAT_FLAGS as readonly string[]).includes(s);
}

// Returns the unknown flags in a candidate flag list.
export function unknownFlags(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter((f): f is string => typeof f === 'string' && !isHeatFlag(f));
}

// True when a person carries at least one known heat-risk flag.
export function personHasRisk(p: { flags?: string[] }): boolean {
  return (p.flags ?? []).some((f) => isHeatFlag(f));
}

// The labels for a person's known flags, in vocabulary order.
export function flagLabels(flags: string[] | undefined): string[] {
  const list = flags ?? [];
  return HEAT_FLAGS.filter((f) => list.includes(f)).map((f) => FLAG_LABELS[f]);
}

// The notes for a person's known flags, in vocabulary order.
export function flagNotes(flags: string[] | undefined): string[] {
  const list = flags ?? [];
  return HEAT_FLAGS.filter((f) => list.includes(f)).map((f) => FLAG_NOTES[f]);
}