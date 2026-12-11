/**
 * Creates the alt text of a decorative icon from its file name,
 * for example '/files/icons/react-native.svg' -> 'react native icon'.
 * These icons stand next to a text label, so the <img> also gets
 * aria-hidden to not make screen readers read the label twice.
 */
export function iconAlt(src: string): string {
    const fileName = src.split('?')[0].split('/').pop() || '';
    const name = fileName
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[-_.]+/g, ' ')
        .trim();
    if (!name) {
        return 'icon';
    }
    return /(icon|logo)$/i.test(name) ? name : name + ' icon';
}
