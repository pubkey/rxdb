/**
 * This file must not import the other files of the storage,
 * so that plugins like dev-mode can import it
 * without bundling the whole LocalStorage RxStorage.
 */
export const RX_STORAGE_NAME_LOCALSTORAGE = 'localstorage';
