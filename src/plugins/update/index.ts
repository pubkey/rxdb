/**
 * this plugin allows delta-updates with mongo-like-syntax
 * It's using mingo internally
 * @link https://github.com/kofrasa/mingo
 */
import { runQueryUpdateFunction } from '../../rx-query-helper.ts';
import type {
    RxDocument,
    RxQuery,
    RxPlugin,
    UpdateQuery,
    RxWriteInput
} from '../../types/index.d.ts';
import { mingoUpdater } from './mingo-updater.ts';
import { splitPushContext } from '../../push-context.ts';

export function incrementalUpdate<RxDocType>(
    this: RxDocument<RxDocType>,
    updateObj: RxWriteInput<UpdateQuery<RxDocType>, RxDocType>
): Promise<RxDocument<RxDocType>> {
    const { document, pushContext } = splitPushContext(updateObj, this.collection.schema.hasPushContext);
    return this.incrementalModify(docData => {
        const updated = mingoUpdater(docData, document);
        return pushContext === undefined ? updated : { ...updated, pushContext };
    });
}

export function update<RxDocType>(
    this: RxDocument<RxDocType>,
    updateObj: RxWriteInput<UpdateQuery<RxDocType>, RxDocType>
): Promise<RxDocument<RxDocType>> {
    const oldDocData = this._data;
    const { document, pushContext } = splitPushContext(updateObj, this.collection.schema.hasPushContext);
    const updated = mingoUpdater(oldDocData, document);
    return this._saveData(pushContext === undefined ? updated : { ...updated, pushContext }, oldDocData);
}

export async function RxQueryUpdate(
    this: RxQuery,
    updateObj: RxWriteInput<UpdateQuery<any>>
): Promise<any> {
    return runQueryUpdateFunction(
        this.asRxQuery,
        (doc) => doc.update(updateObj),
    );
}


export const RxDBUpdatePlugin: RxPlugin = {
    name: 'update',
    rxdb: true,
    prototypes: {
        RxDocument: (proto: any) => {
            proto.update = update;
            proto.incrementalUpdate = incrementalUpdate;
        },
        RxQuery: (proto: any) => {
            proto.update = RxQueryUpdate;
        }
    }
};
