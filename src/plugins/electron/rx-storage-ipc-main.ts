/**
 * This file contains everything
 * that is supposed to run inside of the electron main process
 */
import type {
    RxStorage
} from '../../types/index.d.ts';
import { Subject } from 'rxjs';
import {
    IPC_RENDERER_KEY_PREFIX,
    arrayBuffersToBlobsFromIpc,
    blobsToArrayBuffersForIpc
} from './electron-helper.ts';
import {
    exposeRxStorageRemote,
    RxStorageRemoteExposeSettings,
    MessageToRemote
} from '../storage-remote/index.ts';
import { RXDB_VERSION, isPromise } from '../utils/index.ts';
export function exposeIpcMainRxStorage<T, D>(
    args: {
        key: string;
        storage: RxStorage<T, D>;
        ipcMain: any;
    }
) {
    const channelId = [
        IPC_RENDERER_KEY_PREFIX,
        args.key,
    ].join('|');
    const messages$ = new Subject<MessageToRemote>();
    const connectionIdsByRenderer: Map<any, Set<string>> = new Map();
    args.ipcMain.on(
        channelId,
        (event: any, message: any) => {
            const connectionIds = addOpenRenderer(event.sender);
            if (message) {
                if (message.method === 'create') {
                    connectionIds.add(message.connectionId);
                } else if (message.method === 'close' || message.method === 'remove') {
                    connectionIds.delete(message.connectionId);
                }
                messages$.next(arrayBuffersToBlobsFromIpc(message));
            }
        }
    );
    const addOpenRenderer = (renderer: any): Set<string> => {
        let connectionIds = connectionIdsByRenderer.get(renderer);
        if (!connectionIds) {
            const newConnectionIds = new Set<string>();
            connectionIds = newConnectionIds;
            connectionIdsByRenderer.set(renderer, newConnectionIds);
            renderer.on('destroyed', () => {
                connectionIdsByRenderer.delete(renderer);
                /**
                 * A destroyed renderer never sends the close() calls
                 * of its storage instances.
                 */
                newConnectionIds.forEach(connectionId => messages$.next({
                    connectionId,
                    requestId: 'renderer-destroyed|' + connectionId,
                    method: 'close',
                    version: RXDB_VERSION,
                    params: []
                }));
            });
        }
        return connectionIds;
    };
    const send: RxStorageRemoteExposeSettings['send'] = (msg) => {
        /**
         * TODO we could improve performance
         * by only sending the message to the 'correct' sender.
         */
        const sendToRenderers = (message: any) => {
            connectionIdsByRenderer.forEach((_connectionIds, sender) => {
                sender.send(channelId, message);
            });
        };
        const serialized = blobsToArrayBuffersForIpc(msg);
        if (isPromise(serialized)) {
            (serialized as Promise<any>).then(sendToRenderers);
        } else {
            sendToRenderers(serialized);
        }
    };
    exposeRxStorageRemote({
        storage: args.storage,
        messages$,
        send
    });
}
