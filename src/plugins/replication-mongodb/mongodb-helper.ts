import { Subject } from 'rxjs';
import { RxError, RxTypeError, newRxError } from '../../rx-error.ts';
import {
    errorToPlainJson,
    flatClone,
    toArray
} from '../utils/index.ts';
import type {
    MongoDBChangeStreamResumeToken
} from './mongodb-types';
import {
    Collection as MongoCollection,
    ChangeStream,
    WithId
} from 'mongodb';
import type { RxDocumentData, WithDeleted } from '../../types/rx-storage';

export async function startChangeStream(
    mongoCollection: MongoCollection<any>,
    resumeToken?: MongoDBChangeStreamResumeToken,
    errorSubject?: Subject<RxError | RxTypeError>
): Promise<ChangeStream> {
    const changeStream = mongoCollection.watch([], resumeToken ? { resumeAfter: resumeToken } : {

    });

    if (errorSubject) {
        changeStream.on('error', (err: any) => {
            const emitError = newRxError('RC_STREAM', {
                errors: toArray(err).map(er => errorToPlainJson(er))
            });
            errorSubject.next(emitError);
        });
    }
    return changeStream;
}


/**
 * When deletedField is given, deleted documents are kept
 * in the MongoDB collection with the value true in that field.
 */
export function mongodbDocToRxDB<DocType>(
    primaryPath: string,
    doc: WithId<DocType>,
    deletedField?: string
): WithDeleted<DocType> {
    if (primaryPath === '_id' && typeof doc._id !== 'string') {
        throw newRxError('MG1', {
            document: doc
        });
    }

    const useDoc: any = flatClone(doc);
    if (deletedField) {
        const deleted = !!useDoc[deletedField];
        delete useDoc[deletedField];
        useDoc._deleted = deleted;
    } else {
        useDoc._deleted = false;
    }

    if (primaryPath === '_id') {
        return useDoc;
    } else {
        delete useDoc._id;
        return useDoc;
    }
}


/**
 * MongoDB operations like mongoCollection.updateOne() will mutate the input!
 * So we have to flat-clone first here.
 * Also we do not want to store RxDB-specific metadata in the mongodb database.
 */
export function rxdbDocToMongo<DocType>(doc: RxDocumentData<DocType>): DocType {
    const ret: any = flatClone(doc);
    delete ret._deleted;
    delete ret._meta;
    delete ret._attachments;
    return ret;
}
