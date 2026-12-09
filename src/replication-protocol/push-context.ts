import type {
    RxStoredPushContext,
    RxReplicationWriteToMasterRow,
    RxPushContextRevision,
    RxStorageInstanceReplicationState,
    RxStorageReplicationMeta,
    RxStorageWriteError
} from '../types/index.d.ts';
import { clone, createRevision, ensureNotFalsy, now } from '../plugins/utils/index.ts';
import { isSamePushContextRevision } from '../push-context.ts';

export const PUSH_CONTEXT = Symbol('pushContext');

export type PushRowWithContext<Doc> = RxReplicationWriteToMasterRow<Doc> & { [PUSH_CONTEXT]?: RxStoredPushContext; };

export function pushContextForRow(row: PushRowWithContext<unknown>): RxStoredPushContext | undefined {
    const pushContext = row[PUSH_CONTEXT];
    return pushContext && clone(pushContext);
}

export async function persistPushContextAcknowledgement<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    error: RxStorageWriteError<RxStorageReplicationMeta<RxDocType, any>>,
    sourceRevision: RxPushContextRevision
): Promise<void> {
    let writeError = error;
    while (!state.events.canceled.getValue()) {
        if (writeError.status !== 409) {
            throw writeError;
        }
        const previous = ensureNotFalsy(writeError.documentInDb);
        const acknowledged = previous._meta.acknowledgedPushContextRevision;
        if (
            isSamePushContextRevision(sourceRevision, acknowledged) ||
            (acknowledged && acknowledged.lwt > sourceRevision.lwt)
        ) {
            return;
        }
        const result = await state.input.metaInstance.bulkWrite([{
            previous,
            document: {
                ...previous,
                _rev: createRevision(await state.checkpointKey, previous),
                _meta: { ...previous._meta, lwt: now(), acknowledgedPushContextRevision: sourceRevision }
            }
        }], 'replication-up-acknowledge-push-context');
        if (result.error.length === 0) {
            return;
        }
        writeError = result.error[0];
    }
}
