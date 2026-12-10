import { PREMIUM_HINT_FOOTER } from '../utils/index.ts';
import type { PremiumHint } from '../utils/index.ts';

export const RX_STORAGE_NAME_LOCALSTORAGE = 'localstorage';

export const PREMIUM_HINT_LOCALSTORAGE: PremiumHint = {
    id: 'localstorage',
    lines: [
        '-------------- RxDB Premium hint: storage ---------------------------',
        'You are using the LocalStorage RxStorage https://rxdb.info/rx-storage-localstorage.html?console=localstorage ',
        'This is a great option to get started. But browsers limit localStorage to around 5 MB per domain',
        'and the storage is not optimized for large datasets or heavy writes.',
        'For professional projects we recommend the IndexedDB RxStorage from the Premium Plugins:',
        ' https://rxdb.info/premium/?console=localstorage '
    ].concat(PREMIUM_HINT_FOOTER)
};
