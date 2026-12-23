import {
    concatMap
} from 'rxjs';
import {
    clone
} from '../utils/index.ts';
import type {
    ReplicationEndpointTesterOptions
} from './types.ts';
import {
    push
} from './helpers.ts';

/**
 * When a pull.modifier or a push.modifier is given,
 * the handlers are wrapped like the replication does it,
 * so that the checks run on documents in the format of the collection.
 * The deletedField is swapped to _deleted before the pull.modifier runs
 * and back after the push.modifier has run.
 */
export function applyModifiers(
    options: ReplicationEndpointTesterOptions<any, any>
): ReplicationEndpointTesterOptions<any, any> {
    const pullModifier = options.pull && options.pull.modifier;
    const pushModifier = options.push && options.push.modifier;
    if (!pullModifier && !pushModifier) {
        return options;
    }
    const deletedField = options.deletedField ?? '_deleted';
    const swapField = (doc: any, from: string, to: string) => {
        if (from === to) {
            return doc;
        }
        const ret = Object.assign({}, doc);
        ret[to] = !!ret[from];
        delete ret[from];
        return ret;
    };
    const toCollectionFormat = (docs: any[]) => Promise.all(
        docs.map(async (doc) => {
            const useDoc = swapField(doc, deletedField, '_deleted');
            return pullModifier ? await pullModifier(useDoc) : useDoc;
        })
    );
    const toMasterFormat = async (doc: any) => {
        const useDoc = pushModifier ? await pushModifier(clone(doc)) : doc;
        return useDoc === null ? null : swapField(useDoc, '_deleted', deletedField);
    };
    const pull = options.pull;
    const push = options.push;
    return Object.assign({}, options, {
        deletedField: '_deleted',
        pull: pull ? {
            batchSize: pull.batchSize,
            handler: async (checkpoint: any, batchSize: number) => {
                const result = await pull.handler(checkpoint, batchSize);
                return {
                    checkpoint: result.checkpoint,
                    documents: await toCollectionFormat(result.documents)
                };
            },
            stream$: pull.stream$ ? pull.stream$.pipe(
                concatMap(async (event) => event === 'RESYNC' ? event : {
                    checkpoint: event.checkpoint,
                    documents: await toCollectionFormat(event.documents)
                })
            ) : undefined
        } : undefined,
        push: push ? {
            handler: async (rows: any[]) => {
                const useRows: any[] = [];
                for (const row of rows) {
                    const newDocumentState = await toMasterFormat(row.newDocumentState);
                    if (newDocumentState === null) {
                        continue;
                    }
                    useRows.push({
                        newDocumentState,
                        assumedMasterState: row.assumedMasterState
                            ? await toMasterFormat(row.assumedMasterState)
                            : undefined
                    });
                }
                if (useRows.length === 0) {
                    return [];
                }
                return toCollectionFormat(await push.handler(useRows));
            }
        } : undefined
    });
}
