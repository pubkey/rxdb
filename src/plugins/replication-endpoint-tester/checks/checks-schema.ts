import {
    deepEqual,
    randomToken
} from '../../utils/index.ts';
import type {
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    fail,
    skip,
    json,
    newDocument,
    newTestId,
    idOf,
    findById,
    pullAll,
    latestCheckpoint,
    push,
    findWrongTypeField,
    pushIsAccepted
} from '../helpers.ts';

export const SCHEMA_CHECKS: Check[] = [
    {
        id: 'push-reject-unknown-field',
        title: 'Push handler rejects a document with a field that is not in the schema',
        requires: [],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const field = 'rxdbEndpointTest' + randomToken(8);
            doc[field] = 'not-in-schema';
            ctx.skipSchemaIds.add(idOf(ctx, doc));
            let result: any[];
            try {
                result = await push(ctx, [{ newDocumentState: doc }]);
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                return;
            }
            if (result.length === 0) {
                throw fail(
                    'The push handler accepted the document ' + json(doc) + ' which has the field "' + field + '" that is not defined in the schema.',
                    RECOMMENDATIONS.unknownField
                );
            }
        }
    },
    {
        id: 'push-reject-wrong-type',
        title: 'Push handler rejects a document with a field of the wrong type',
        requires: [],
        run: async (ctx) => {
            const wrong = findWrongTypeField(ctx);
            if (!wrong) {
                throw skip('Not run because the schema has no top-level field with a single type of string, number, integer, boolean, array or object.');
            }
            const doc = newDocument(ctx);
            doc[wrong.field] = wrong.value;
            if (await pushIsAccepted(ctx, doc)) {
                throw fail(
                    'The push handler accepted the document ' + json(doc) + ' where the field "' + wrong.field + '" has the value ' + json(wrong.value) + ' although the schema defines the type "' + wrong.type + '".',
                    RECOMMENDATIONS.wrongType
                );
            }
        }
    },
    {
        id: 'push-reject-long-primary-key',
        title: 'Push handler rejects a primary key that is longer than the maxLength of the schema',
        requires: [],
        run: async (ctx) => {
            const properties: any = ctx.options.schema.properties || {};
            const primaryProperty = properties[ctx.primaryPath];
            const maxLength = primaryProperty ? primaryProperty.maxLength : undefined;
            if (typeof maxLength !== 'number') {
                throw skip('Not run because the primary key has no maxLength in the schema.');
            }
            const base = newTestId(ctx) + '-';
            const doc = newDocument(ctx, base + 'x'.repeat(Math.max(1, maxLength + 1 - base.length)));
            if (await pushIsAccepted(ctx, doc)) {
                throw fail(
                    'The push handler accepted a document with a primary key of ' + idOf(ctx, doc).length + ' characters although the schema has a maxLength of ' + maxLength + '.',
                    RECOMMENDATIONS.longPrimaryKey
                );
            }
        }
    },
    {
        id: 'push-overwrites-server-fields',
        title: 'Server-only fields that the client sends are overwritten by the server',
        requires: ['pull'],
        run: async (ctx) => {
            if (ctx.ignoreFields.length === 0) {
                throw skip('Not run because the serverFields option is empty.');
            }
            const properties: any = ctx.options.schema.properties || {};
            const checkpoint = await latestCheckpoint(ctx);
            const doc = newDocument(ctx);
            const clientValues: any = {};
            ctx.ignoreFields.forEach(field => {
                const property = properties[field];
                const isNumber = property && (property.type === 'number' || property.type === 'integer');
                clientValues[field] = isNumber ?
                    (typeof property.maximum === 'number' ? property.maximum : 8640000000000000) :
                    '9999-12-31T23:59:59.999Z';
                doc[field] = clientValues[field];
            });
            if (!(await pushIsAccepted(ctx, doc))) {
                return;
            }
            const pulled = findById(ctx, (await pullAll(ctx, checkpoint)).documents, idOf(ctx, doc));
            if (!pulled) {
                return;
            }
            const kept = ctx.ignoreFields.filter(field => deepEqual(pulled[field], clientValues[field]));
            if (kept.length > 0) {
                throw fail(
                    'The server stored the values ' + json(kept.map(field => field + '=' + json(clientValues[field]))) + ' that the client has sent for the server-only fields.',
                    RECOMMENDATIONS.serverFieldsOverwritten
                );
            }
        }
    },
    {
        id: 'documents-match-schema',
        title: 'Documents from the pull handler, the pull stream and the push conflicts match the schema',
        requires: [],
        run: (ctx) => {
            if (ctx.schemaViolations.length > 0) {
                const first = ctx.schemaViolations[0];
                const sources = Array.from(new Set(ctx.schemaViolations.map(v => v.source)));
                throw fail(
                    ctx.schemaViolations.length + ' documents from the ' + sources.join(', ') +
                    ' do not match the schema. The first one is ' + json(first.doc) +
                    ' from the ' + first.source + ' with the errors: ' + first.errors.join(', ') + '.',
                    RECOMMENDATIONS.schemaViolation
                );
            }
            return Promise.resolve();
        }
    },
];
