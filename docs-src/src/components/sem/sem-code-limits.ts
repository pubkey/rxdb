/**
 * Maximum characters per line of a code tab. Longer lines would make
 * the code window scroll sideways or wrap on a desktop screen.
 * In its own module without Docusaurus imports, so that the validator
 * also runs in the command line tool.
 */
export const SEM_CODE_TAB_MAX_LINE_LENGTH = 62;

export function findTooLongCodeLines(code: string): string[] {
    return code.split('\n').filter(line => line.length > SEM_CODE_TAB_MAX_LINE_LENGTH);
}
