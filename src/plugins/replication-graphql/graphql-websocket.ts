/**
 * Import from 'graphql-ws/client' instead of 'graphql-ws' so that
 * only the zero-dependency client is bundled. The package root also
 * contains the server code which pulls in the whole graphql package.
 * @link https://github.com/enisdenjo/graphql-ws/blob/master/CHANGELOG.md#600
 */
import { Client, createClient } from 'graphql-ws/client';
import { getFromMapOrCreate, getFromMapOrThrow } from '../../plugins/utils/index.ts';
import { WebSocket } from 'ws';
import { RxGraphQLPullWSOptions } from '../../types';

export type WebsocketWithRefCount = {
    url: string;
    socket: Client;
    refCount: number;
};

export const GRAPHQL_WEBSOCKET_BY_URL: Map<string, WebsocketWithRefCount> = new Map();


export function getGraphQLWebSocket(
    url: string,
    headers?: { [k: string]: string; } | (() => { [k: string]: string; }),
    options: RxGraphQLPullWSOptions = {},
    socketKey: string = url
): Client {

    const has = getFromMapOrCreate(
        GRAPHQL_WEBSOCKET_BY_URL,
        socketKey,
        () => {
            /**
             * graphql-ws calls this function each time it opens a connection,
             * so that a reconnect uses the headers that are set at that time.
             */
            const connectionParamsHeaders = headers ? () => ({
                headers: typeof headers === 'function' ? headers() : headers
            }) : undefined;
            const wsClient = createClient({
                ...options,
                url,
                shouldRetry: () => true,
                webSocketImpl: WebSocket,
                connectionParams: options.connectionParams || connectionParamsHeaders,
            });
            return {
                url,
                socket: wsClient,
                refCount: 1
            };
        },
        (value) => {
            value.refCount = value.refCount + 1;
        }
    );
    return has.socket;
}


export function removeGraphQLWebSocketRef(
    socketKey: string
) {
    const obj = getFromMapOrThrow(GRAPHQL_WEBSOCKET_BY_URL, socketKey);
    obj.refCount = obj.refCount - 1;
    if (obj.refCount === 0) {
        GRAPHQL_WEBSOCKET_BY_URL.delete(socketKey);
        obj.socket.dispose();
    }
}
