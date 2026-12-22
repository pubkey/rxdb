import { ensureRxStorageInstanceParamsAreCorrect } from '../../rx-storage-helper.ts';
import type { RxStorage, RxStorageInstance, RxStorageInstanceCreationParams } from '../../types/index';
import { RXDB_VERSION } from '../utils/utils-rxdb-version.ts';
import {
    LocalstorageInstanceCreationOptions,
    LocalstorageStorageInternals,
    LocalstorageStorageSettings,
    RxStorageInstanceLocalstorage,
    createLocalstorageStorageInstance
} from './rx-storage-instance-localstorage.ts';
import {
    PREMIUM_HINT_LOCALSTORAGE,
    RX_STORAGE_NAME_LOCALSTORAGE
} from './localstorage-helper.ts';
import { showPremiumHintOnce } from '../utils/index.ts';
export * from './localstorage-mock.ts';
export * from './localstorage-helper.ts';

export class RxStorageLocalstorage implements RxStorage<
    LocalstorageStorageInternals,
    LocalstorageInstanceCreationOptions
> {
    public name = RX_STORAGE_NAME_LOCALSTORAGE;
    readonly rxdbVersion = RXDB_VERSION;

    constructor(
        public settings: LocalstorageStorageSettings
    ) { }

    public createStorageInstance<RxDocType>(
        params: RxStorageInstanceCreationParams<RxDocType, LocalstorageInstanceCreationOptions>
    ): Promise<RxStorageInstanceLocalstorage<RxDocType>> {
        ensureRxStorageInstanceParamsAreCorrect(params);
        if (params.devMode) {
            showPremiumHintOnce(PREMIUM_HINT_LOCALSTORAGE);
        }
        const useSettings = Object.assign(
            {},
            this.settings,
            params.options
        );
        return createLocalstorageStorageInstance(this, params, useSettings);
    }
}


/**
 * The free RxStorage that persists to the localStorage of the browser.
 * Made for small amounts of data. The storage quota of localStorage applies.
 * The IndexedDB and OPFS storages for larger data are part of RxDB Premium.
 * Pricing and license: https://rxdb.info/premium/
 * Free and paid storages for each runtime: https://rxdb.info/storage-per-runtime.html
 * Documentation: https://rxdb.info/rx-storage-localstorage.html
 */
export function getRxStorageLocalstorage(
    settings: Partial<LocalstorageStorageSettings> = {}
): RxStorageLocalstorage {
    const storage = new RxStorageLocalstorage(settings);
    return storage;
}
