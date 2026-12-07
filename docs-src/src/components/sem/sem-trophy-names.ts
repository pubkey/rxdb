/**
 * Names of the trophies that a `trophy` section can show.
 * In its own module without Docusaurus imports, so that the validator
 * also runs in the command line tool.
 */
export const SEM_TROPHY_NAMES = ['github', 'discord', 'twitter', 'mongodb', 'supabase', 'tanstack'] as const;
export type SemTrophyName = typeof SEM_TROPHY_NAMES[number];

export function isSemTrophyName(name: unknown): name is SemTrophyName {
    return typeof name === 'string' && (SEM_TROPHY_NAMES as readonly string[]).includes(name);
}
