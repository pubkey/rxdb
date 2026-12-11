import { newRxError } from '../../rx-error.ts';
import { setOwnProperty } from '../utils/index.ts';
import { fillPrimaryKey, getPrimaryFieldOfPrimaryKey, getSchemaByObjectPath } from '../../rx-schema-helper.ts';
import { RX_COLLECTION_BULK_INSERT_CONTEXT } from '../../rx-storage-helper.ts';
import type { BulkWriteRow, JsonSchema, RxDocumentData, RxJsonSchema, RxStorageInstance } from '../../types/index.d.ts';

/**
 * Strip Blob data from _attachments so that
 * the structured-clone / JSON check does not fail on Blob objects.
 */
function stripBlobsFromAttachments(
    attachments: Record<string, any> | undefined
): Record<string, any> {
    if (!attachments) {
        return {};
    }
    const ret: Record<string, any> = {};
    for (const [key, val] of Object.entries(attachments)) {
        const clone = Object.assign({}, val);
        delete clone.data;
        setOwnProperty(ret, key, clone);
    }
    return ret;
}

export function ensurePrimaryKeyValid(
    primaryKey: string,
    docData: RxDocumentData<any>
) {
    if (!primaryKey) {
        throw newRxError('DOC20', {
            primaryKey,
            document: docData
        });
    }


    /**
     * This is required so that we can left-pad
     * the primaryKey and we are still able to de-left-pad
     * it to get again the original key.
     */
    if (
        primaryKey !== primaryKey.trim()
    ) {
        throw newRxError('DOC21', {
            primaryKey,
            document: docData
        });
    }
    if (
        primaryKey.includes('\r') ||
        primaryKey.includes('\n')
    ) {
        throw newRxError('DOC22', {
            primaryKey,
            document: docData
        });
    }
    if (
        primaryKey.includes('"')
    ) {
        throw newRxError('DOC23', {
            primaryKey,
            document: docData
        });
    }
}

/**
 * Deeply checks if the object contains an
 * instance of the JavaScript Date class.
 * @recursive
 */
export function containsDateInstance(obj: any): boolean {
    if (typeof obj !== 'object' || obj === null) {
        return false;
    }
    for (let key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            if (obj[key] instanceof Date) {
                return true;
            }
            if (typeof obj[key] === 'object' && containsDateInstance(obj[key])) {
                return true;
            }
        }
    }
    return false;
}


export function checkWriteRows<RxDocType>(
    storageInstance: RxStorageInstance<RxDocType, any, any, any>,
    rows: BulkWriteRow<RxDocType>[],
    context: string
) {
    const primaryPath = getPrimaryFieldOfPrimaryKey(storageInstance.schema.primaryKey);
    for (const writeRow of rows) {
        // ensure that the primary key has not been changed
        writeRow.document = fillPrimaryKey(
            primaryPath,
            storageInstance.schema,
            writeRow.document
        );

        const primaryKey = (writeRow.document as any)[primaryPath];
        if (context === RX_COLLECTION_BULK_INSERT_CONTEXT && typeof primaryKey === 'string') {
            ensurePrimaryKeyValid(primaryKey, writeRow.document);
        }

        /**
         * Writes and their results are mapped by the document id,
         * so an update must not change the primary key.
         * A modifier is checked by RxSchema.validateChange(),
         * this also detects a change made by a preSave hook.
         */
        if (
            writeRow.previous &&
            (writeRow.previous as any)[primaryPath] !== (writeRow.document as any)[primaryPath]
        ) {
            throw newRxError('DOC9', {
                dataBefore: writeRow.previous,
                dataAfter: writeRow.document,
                fieldName: primaryPath
            });
        }

        /**
         * Ensure that _meta fields have been merged
         * and not replaced.
         * This is important so that when one plugin A
         * sets a _meta field and another plugin B does a write
         * to the document, it must be ensured that the
         * field of plugin A was not removed.
         */
        if (writeRow.previous) {
            Object.keys(writeRow.previous._meta)
                .forEach(metaFieldName => {
                    if (!Object.prototype.hasOwnProperty.call(writeRow.document._meta, metaFieldName)) {
                        throw newRxError('SNH', {
                            dataBefore: writeRow.previous,
                            dataAfter: writeRow.document,
                            args: {
                                metaFieldName
                            }
                        });
                    }
                });
        }

        /**
         * Ensure it can be structured cloned.
         */
        try {
            /**
             * Notice that structuredClone() is not available
             * in ReactNative, so we test for JSON.stringify() instead
             * @link https://github.com/pubkey/rxdb/issues/5046#issuecomment-1827374498
             */
            if (typeof structuredClone === 'function') {
                structuredClone(writeRow);
            } else {
                /**
                 * JSON.stringify cannot handle Blob objects,
                 * so we must strip them from _attachments before checking.
                 */
                const checkRow = Object.assign({}, writeRow, {
                    document: Object.assign({}, writeRow.document, {
                        _attachments: stripBlobsFromAttachments(writeRow.document._attachments)
                    })
                });
                if (writeRow.previous) {
                    checkRow.previous = Object.assign({}, writeRow.previous, {
                        _attachments: stripBlobsFromAttachments(writeRow.previous._attachments)
                    });
                }
                JSON.parse(JSON.stringify(checkRow));
            }
        } catch (err) {
            throw newRxError('DOC24', {
                collection: storageInstance.collectionName,
                document: writeRow.document
            });
        }


        /**
         * Ensure it does not contain a Date() object
         */
        if (containsDateInstance(writeRow.document)) {
            throw newRxError('DOC24', {
                collection: storageInstance.collectionName,
                document: writeRow.document
            });
        }
    }

}

/**
 * Returns true when the path points into an object of the schema
 * that allows keys which are not defined in its properties,
 * or when the path exists in one of the anyOf, oneOf or allOf sub-schemas.
 */
function isInFreeFormObject(jsonSchema: JsonSchema, path: string): boolean {
    const parts = path.split('.');
    let current: JsonSchema | undefined = jsonSchema;
    for (let i = 0; i < parts.length && current; i++) {
        const subSchemas = [
            ...(current.anyOf || []),
            ...(current.oneOf || []),
            ...(current.allOf || [])
        ];
        const restPath = parts.slice(i).join('.');
        if (subSchemas.some(subSchema => isInFreeFormObject(subSchema, restPath))) {
            return true;
        }
        if (current.properties && !current.additionalProperties) {
            const part = parts[i];
            current = Object.prototype.hasOwnProperty.call(current.properties, part)
                ? current.properties[part]
                : getPatternPropertiesSchema(current, part);
        } else {
            const type = current.type;
            return type === 'object' || (Array.isArray(type) && type.includes('object'));
        }
    }
    return !!current;
}

function getPatternPropertiesSchema(schema: JsonSchema, key: string): JsonSchema | undefined {
    const patternProperties = schema.patternProperties;
    if (!patternProperties) {
        return undefined;
    }
    const pattern = Object.keys(patternProperties).find(p => new RegExp(p, 'u').test(key));
    return pattern ? patternProperties[pattern] : undefined;
}

function isPathInsideOfArray(jsonSchema: JsonSchema, path: string): boolean {
    const parentParts = path.split('.').slice(0, -1);
    let current: JsonSchema | undefined = jsonSchema;
    for (const part of parentParts) {
        current = current.properties && Object.prototype.hasOwnProperty.call(current.properties, part)
            ? current.properties[part]
            : getPatternPropertiesSchema(current, part);
        if (!current) {
            return false;
        }
        const type = current.type;
        if (!current.properties && (type === 'array' || (Array.isArray(type) && type.includes('array')))) {
            return true;
        }
    }
    return false;
}

/**
 * Throws when RxDocument.get$() is called with a path
 * that can never exist in documents of the given schema
 * or that points into an array item.
 */
export function ensurePathCanBeObserved(jsonSchema: RxJsonSchema<any>, path: string) {
    if (isPathInsideOfArray(jsonSchema as JsonSchema, path)) {
        throw newRxError('DOC1', {
            path
        });
    }
    if (
        !getSchemaByObjectPath(jsonSchema, path) &&
        !isInFreeFormObject(jsonSchema as JsonSchema, path)
    ) {
        throw newRxError('DOC4', {
            path
        });
    }
}
