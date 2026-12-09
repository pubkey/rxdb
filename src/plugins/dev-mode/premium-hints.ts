import type { RxDatabaseCreator } from '../../types/index.d.ts';
import { hasPremiumFlag } from '../utils/index.ts';

export type PremiumHint = {
    id: string;
    lines: string[];
};

/**
 * Equals RX_STORAGE_NAME_LOCALSTORAGE. Not imported from the storage plugin,
 * so that the dev-mode plugin does not bundle the LocalStorage RxStorage.
 */
const STORAGE_NAME_LOCALSTORAGE = 'localstorage';

const HINT_FOOTER = [
    'If you already purchased premium access you can disable this log by calling the setPremiumFlag() function from rxdb-premium/plugins/shared.',
    'You can also disable it by calling disableWarnings() from the dev-mode plugin.',
    '---------------------------------------------------------------------'
];

export const PREMIUM_HINT_LOCALSTORAGE: PremiumHint = {
    id: 'localstorage',
    lines: [
        '-------------- RxDB Premium hint: storage ---------------------------',
        'You are using the LocalStorage RxStorage https://rxdb.info/rx-storage-localstorage.html?console=localstorage ',
        'This is a great option to get started. But browsers limit localStorage to around 5 MB per domain',
        'and the storage is not optimized for large datasets or heavy writes.',
        'For professional projects we recommend the IndexedDB RxStorage from the Premium Plugins:',
        ' https://rxdb.info/premium/?console=localstorage '
    ].concat(HINT_FOOTER)
};

export const PREMIUM_HINT_ENCRYPTION: PremiumHint = {
    id: 'encryption',
    lines: [
        '-------------- RxDB Premium hint: encryption ------------------------',
        'You are creating an encrypted database https://rxdb.info/encryption.html?console=encryption ',
        'The free encryption-crypto-js plugin is based on the discontinued crypto-js library',
        'and stores unauthenticated AES-CBC. Do not use it for security relevant data.',
        'The encryption-web-crypto plugin from the Premium Plugins uses the native Web Crypto API',
        'with authenticated AES-GCM and has faster document inserts:',
        ' https://rxdb.info/premium/?console=encryption '
    ].concat(HINT_FOOTER)
};

/**
 * The validation wrapper sets the storage name to
 * 'validate-[validator]-[name of the wrapped storage]',
 * the other storage wrappers keep the name of the wrapped storage.
 */
function usesStorage(storageName: string, name: string): boolean {
    return storageName === name || storageName.endsWith('-' + name);
}

/**
 * Returns the hints that fit to the way the database is created.
 */
export function getPremiumHints(
    args: Pick<RxDatabaseCreator<any, any>, 'storage' | 'password'>
): PremiumHint[] {
    const ret: PremiumHint[] = [];
    if (usesStorage(args.storage.name, STORAGE_NAME_LOCALSTORAGE)) {
        ret.push(PREMIUM_HINT_LOCALSTORAGE);
    }
    if (args.password) {
        ret.push(PREMIUM_HINT_ENCRYPTION);
    }
    return ret;
}

const shownPremiumHints = new Set<string>();

/**
 * Logs each fitting hint once per JavaScript runtime.
 * Logs nothing when the premium flag is set.
 */
export async function showPremiumHints(
    args: Pick<RxDatabaseCreator<any, any>, 'storage' | 'password'>
): Promise<PremiumHint[]> {
    const hints = getPremiumHints(args).filter(hint => !shownPremiumHints.has(hint.id));
    if (hints.length === 0) {
        return [];
    }
    hints.forEach(hint => shownPremiumHints.add(hint.id));
    if (await hasPremiumFlag()) {
        return [];
    }
    hints.forEach(hint => console.warn(hint.lines.join('\n')));
    return hints;
}
