import { Subject } from 'rxjs';
import {
    getRxStorageRemote,
    RxStorageRemote,
    RxStorageRemoteSettings,
    MessageFromRemote
} from '../storage-remote/index.ts';
import {
    IPC_RENDERER_KEY_PREFIX,
    arrayBuffersToBlobsFromIpc,
    blobsToArrayBuffersForIpc
} from './electron-helper.ts';
import { PROMISE_RESOLVE_VOID, isPromise } from '../utils/index.ts';

export type RxStorageIpcRendererSettings = {
    /**
     * Set the same key on both sides
     * to ensure that messages do not get mixed
     * up when you use more than one storage.
     */
    key: string;
    ipcRenderer: any;
    mode?: RxStorageRemoteSettings['mode'];
};

export type RxStorageIpcRenderer = RxStorageRemote;
/**
 * An RxStorage for the renderer process of Electron that forwards all calls to a storage in the main process.
 * Documentation: https://rxdb.info/electron.html
 * Free and paid storages for each runtime: https://rxdb.info/storage-per-runtime.html
 */
export function getRxStorageIpcRenderer(
    settings: RxStorageIpcRendererSettings
): RxStorageIpcRenderer {
    const channelId = [
        IPC_RENDERER_KEY_PREFIX,
        settings.key
    ].join('|');

    const storage = getRxStorageRemote({
        identifier: 'electron-ipc-renderer|' + settings.key,
        mode: settings.mode,
        messageChannelCreator() {
            const messages$ = new Subject<MessageFromRemote>();
            const listener = (_event: any, message: any) => {
                messages$.next(arrayBuffersToBlobsFromIpc(message));
            };
            settings.ipcRenderer.on(channelId, listener);
            settings.ipcRenderer.postMessage(
                channelId,
                false
            );
            return Promise.resolve({
                messages$,
                send(msg) {
                    const postMessage = (message: any) => settings.ipcRenderer.postMessage(
                        channelId,
                        message
                    );
                    const serialized = blobsToArrayBuffersForIpc(msg);
                    if (isPromise(serialized)) {
                        (serialized as Promise<any>).then(postMessage);
                    } else {
                        postMessage(serialized);
                    }
                },
                close() {
                    settings.ipcRenderer.removeListener(channelId, listener);
                    return PROMISE_RESOLVE_VOID;
                }
            });
        },
    });
    return storage;
}
