import type {
    MaybePromise,
    ReplicationOptions,
    ReplicationPullOptions,
    ReplicationPushOptions
} from '../../types/index.d.ts';
import type { SignalingOptions } from './signaling.ts';

export type WebDAVCheckpointType = {
    /**
     * getlastmodified of the last pulled file, as unix time in milliseconds.
     */
    lastModified: number;
    /**
     * getlastmodified only has a precision of one second.
     * This list contains the names of the files that were already
     * pulled and have exactly that lastModified.
     */
    namesAtLastModified: string[];
    /**
     * Sequence number of the change log up to which all changes were pulled.
     * Only set after the folder listing was iterated completely once.
     * From then on, a pull reads the change log instead of listing the folder
     * and lastModified is only used when the change log no longer
     * reaches back to this sequence number.
     */
    seq?: number;
};

export type WebDAVHeaders = Record<string, string>;

export type WebDAVOptions = {
    /**
     * Base URL of the WebDAV endpoint, without trailing slash.
     * Example: 'https://cloud.example.com/remote.php/dav/files/alice'
     */
    url: string;
    /**
     * Folder below the url where all data of this collection is stored.
     * Example: 'rxdb/my-app/todos'
     */
    folderPath: string;
    /**
     * Headers sent with every request, for example Authorization.
     * A function is called before each request,
     * so that an expired token can be replaced.
     * (optional)
     */
    headers?: WebDAVHeaders | (() => MaybePromise<WebDAVHeaders>);
    /**
     * Custom fetch method, for example a native HTTP client
     * in Capacitor or React Native to avoid CORS.
     * (optional) [default=globalThis.fetch]
     */
    fetch?: typeof fetch;
    /**
     * Time in milliseconds after which a lock
     * of a crashed client is taken over.
     * (optional) [default=60000]
     */
    transactionTimeout?: number;
    /**
     * Time in milliseconds between two checks for remote changes.
     * Only used when live is true.
     * (optional) [default=10000]
     */
    pollInterval?: number;
};

export type WebDAVOptionsWithDefaults = {
    url: string;
    folderPath: string;
    headers?: WebDAVHeaders | (() => MaybePromise<WebDAVHeaders>);
    fetch?: typeof fetch;
    transactionTimeout: number;
    pollInterval: number;
};

export type WebDAVFolderEntry = {
    /**
     * Name of the file or folder as it is stored on the server.
     */
    name: string;
    /**
     * Unix time in milliseconds, 0 when the server did not send it.
     */
    lastModified: number;
    isFolder: boolean;
};

export type WebDAVFolderListing = {
    entries: WebDAVFolderEntry[];
    /**
     * Date header of the response, unix time in milliseconds.
     */
    serverTime: number;
};

export type WebDAVJsonFile<T> = {
    /**
     * undefined when the file is empty.
     */
    content: T | undefined;
    lastModified: number;
    serverTime: number;
};

export type SyncOptionsWebDAV<RxDocType> = Omit<
    ReplicationOptions<RxDocType, any>,
    'pull' | 'push' | 'deletedField'
> & {
    webdav: WebDAVOptions;
    signalingOptions?: SignalingOptions;
    /**
     * Set to false to not replicate attachments.
     * (optional) [default=true when the schema has attachments]
     */
    attachments?: boolean;
    pull?: Omit<ReplicationPullOptions<RxDocType, WebDAVCheckpointType>, 'handler' | 'stream$'>;
    push?: Omit<ReplicationPushOptions<RxDocType>, 'handler'>;
};
