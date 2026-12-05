import { ANIMATION_GROUPS } from '../animations';

/**
 * Names of the docs animations that the `animation` block can show.
 * In its own module without Docusaurus imports, so that the validator
 * also runs in the command line tool.
 */
export const SEM_ANIMATION_NAMES: string[] = ANIMATION_GROUPS.flatMap(group => group.animations.map(entry => entry.name));

export function isSemAnimationName(name: unknown): boolean {
    return typeof name === 'string' && SEM_ANIMATION_NAMES.includes(name);
}
