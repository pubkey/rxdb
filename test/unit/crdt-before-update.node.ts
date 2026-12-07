/**
 * Adds the CRDT plugin before the update plugin.
 * This is run in a separate node-process via plugin.test.ts
 * because the other tests add the update plugin first.
 */

import assert from 'assert';

/**
 * exit with non-zero on unhandledRejection
 */
process.on('unhandledRejection', function (err) {
    console.log('crdt-before-update.node.ts: unhandledRejection');
    console.error(err);
    process.exit(1);
});

import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    ensureNotFalsy
} from '../../plugins/core/index.mjs';
import {
    getRxStorageMemory
} from '../../plugins/storage-memory/index.mjs';
import { RxDBcrdtPlugin, getCRDTSchemaPart } from '../../plugins/crdt/index.mjs';
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
import type {
    RxJsonSchema,
    CRDTDocumentField
} from '../../plugins/core/index.mjs';
addRxPlugin(RxDBcrdtPlugin);
addRxPlugin(RxDBUpdatePlugin);

type DocType = {
    id: string;
    priority: number;
    crdts?: CRDTDocumentField<DocType>;
};
const schema: RxJsonSchema<DocType> = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100
        },
        priority: {
            type: 'number'
        },
        crdts: getCRDTSchemaPart()
    },
    required: ['id', 'priority'],
    crdt: {
        field: 'crdts'
    }
};

const run = async function () {
    const db = await createRxDatabase({
        name: randomToken(10),
        storage: getRxStorageMemory()
    });
    await db.addCollections({
        todos: {
            schema
        }
    });
    const collection = db.todos;
    const getOperationsCount = async () => {
        const current = await collection.findOne('todo1').exec(true);
        return ensureNotFalsy(current.toJSON().crdts).operations.length;
    };

    let doc = await collection.insert({ id: 'todo1', priority: 0 });
    assert.strictEqual(await getOperationsCount(), 1);

    doc = await doc.update({ $inc: { priority: 1 } });
    assert.strictEqual(doc.priority, 1);
    assert.strictEqual(await getOperationsCount(), 2);

    doc = await doc.incrementalUpdate({ $inc: { priority: 1 } });
    assert.strictEqual(doc.priority, 2);
    assert.strictEqual(await getOperationsCount(), 3);

    await collection.findOne('todo1').update({ $inc: { priority: 1 } });
    const latest = await collection.findOne('todo1').exec(true);
    assert.strictEqual(latest.priority, 3);
    assert.strictEqual(await getOperationsCount(), 4);

    await db.close();
};

run();
