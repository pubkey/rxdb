import type {
    RxReplicationWriteToMasterRow,
    WithDeletedAndAttachments
} from '../../types/index.d.ts';
import type { WebDAVUpstreamResult } from './upstream.ts';
import {
    ATTACHMENTS_FOLDER_NAME,
    deletePath,
    ensureFolderExists,
    readBinaryFile,
    runWithConcurrency,
    writeBinaryFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

type AttachmentRef = {
    docId: string;
    digest: string;
};

/**
 * Each attachment is stored as its own binary file
 * at attachments/[encoded document id]/[encoded digest].
 * The files are named by their digest, so a file never changes its content.
 */
export function attachmentFilePath(docId: string, digest: string): string[] {
    return [
        ATTACHMENTS_FOLDER_NAME,
        encodeURIComponent(docId),
        encodeURIComponent(digest)
    ];
}

function attachmentsOf(doc: any): Record<string, any> {
    return doc && doc._attachments ? doc._attachments : {};
}

function hasDigest(doc: any, digest: string): boolean {
    return Object.values(attachmentsOf(doc)).some(attachment => attachment.digest === digest);
}

/**
 * Uploads the attachments that have their data in the push rows.
 * The replication protocol only adds the data of added or changed attachments.
 * This runs before the transaction is started so that the time
 * inside of the lock does not depend on the size of the attachments.
 */
export async function uploadAttachments<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    rows: RxReplicationWriteToMasterRow<RxDocType>[]
): Promise<AttachmentRef[]> {
    const uploads: (AttachmentRef & { data: Blob; type: string })[] = [];
    const docIds = new Set<string>();
    rows.forEach(row => {
        const docId: string = (row.newDocumentState as any)[primaryPath];
        Object.values(attachmentsOf(row.newDocumentState)).forEach(attachment => {
            if (attachment.data instanceof Blob) {
                docIds.add(docId);
                uploads.push({
                    docId,
                    digest: attachment.digest,
                    data: attachment.data,
                    type: attachment.type
                });
            }
        });
    });
    await runWithConcurrency(
        Array.from(docIds),
        docId => ensureFolderExists(options, [ATTACHMENTS_FOLDER_NAME, encodeURIComponent(docId)])
    );
    await runWithConcurrency(
        uploads,
        upload => writeBinaryFile(
            options,
            attachmentFilePath(upload.docId, upload.digest),
            upload.data,
            upload.type
        )
    );
    return uploads.map(upload => ({ docId: upload.docId, digest: upload.digest }));
}

/**
 * Adds the attachment data to the documents so that the
 * replication protocol can write them to the local storage.
 */
export async function downloadAttachments<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    docs: WithDeletedAndAttachments<RxDocType>[]
): Promise<void> {
    const downloads: { attachments: Record<string, any>; attachmentId: string; docId: string }[] = [];
    docs.forEach(doc => {
        const attachments = attachmentsOf(doc);
        Object.keys(attachments).forEach(attachmentId => {
            downloads.push({
                attachments,
                attachmentId,
                docId: (doc as any)[primaryPath]
            });
        });
    });
    await runWithConcurrency(
        downloads,
        async (download) => {
            const attachment = download.attachments[download.attachmentId];
            const data = await readBinaryFile(
                options,
                attachmentFilePath(download.docId, attachment.digest),
                attachment.type
            );
            if (data) {
                download.attachments[download.attachmentId] = Object.assign({}, attachment, { data });
            }
        }
    );
}

/**
 * Deletes the attachment files that are no longer
 * referenced by the document on the server:
 * - Files of attachments that were removed or replaced by the push.
 * - Files that were uploaded for a row that had a conflict.
 * Must run inside of the transaction that has written the documents.
 */
export async function deleteUnusedAttachments<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    upstreamResult: WebDAVUpstreamResult<RxDocType>,
    uploaded: AttachmentRef[],
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>
): Promise<void> {
    const toDelete: AttachmentRef[] = [];
    upstreamResult.written.forEach(written => {
        Object.values(attachmentsOf(written.previous)).forEach(attachment => {
            if (!hasDigest(written.next, attachment.digest)) {
                toDelete.push({ docId: written.id, digest: attachment.digest });
            }
        });
    });
    upstreamResult.conflictRows.forEach(conflict => {
        const docId: string = (conflict.master as any)[primaryPath];
        uploaded
            .filter(upload => upload.docId === docId && !hasDigest(conflict.master, upload.digest))
            .forEach(upload => toDelete.push(upload));
    });
    await runWithConcurrency(
        toDelete,
        ref => deletePath(options, attachmentFilePath(ref.docId, ref.digest))
    );
}
