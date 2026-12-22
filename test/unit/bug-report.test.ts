/**
 * this is a template for a test.
 * If you found a bug, edit this test to reproduce it
 * and than make a pull-request with that failing test.
 * The maintainer will later move your test to the correct position in the test-suite.
 *
 * To run this test do:
 * - 'npm run test:node' so it runs in nodejs
 * - 'npm run test:browser' so it runs in the browser
 */
import assert from 'assert';
import AsyncTestUtil from 'async-test-util';

import {
    createRxDatabase,
    randomToken,
    addRxPlugin
} from '../../plugins/core/index.mjs';
import {
    isNode
} from '../../plugins/test-utils/index.mjs';
import { getRxStorageMemory } from '../../plugins/storage-memory/index.mjs';
import { RxDBMigrationSchemaPlugin } from '../../plugins/migration-schema/index.mjs';

addRxPlugin(RxDBMigrationSchemaPlugin);

describe('bug-report.test.js', () => {
    /**
     * A read error in the upstream initial sync of the replication protocol
     * (upstreamInitialSync() in src/replication-protocol/upstream.ts) is never
     * caught. getLastCheckpointDoc() and getChangedDocumentsSince() reject the
     * streamQueue.up chain, which nothing handles, so firstSyncDone.up never
     * emits and state.events.error never gets the error.
     *
     * A schema migration runs on that replication. When one read of the old
     * collection fails (for example an SQLite "disk I/O error"), migratePromise()
     * neither resolves nor rejects, and the only trace is an unhandled rejection.
     * Write errors are fine: persistToMaster() routes them to events.error.
     */
    it('should fail the migration when a read of the old collection fails, not wait forever', async function () {
        this.timeout(20 * 1000);
        if (!isNode) {
            return;
        }

        let failNextRead = false;
        const memory = getRxStorageMemory();
        const storage = Object.assign({}, memory, {
            async createStorageInstance(params: any) {
                const instance: any = await memory.createStorageInstance(params);
                // The upstream initial sync reads the changes with a query
                // sorted by _meta.lwt (getChangedDocumentsSince()).
                const query = instance.query.bind(instance);
                instance.query = (prepared: any) => {
                    const sortsByLwt = JSON.stringify(prepared.query.sort || []).includes('_meta.lwt');
                    if (
                        failNextRead &&
                        sortsByLwt &&
                        params.collectionName === 'heroes' &&
                        params.schema.version === 0
                    ) {
                        failNextRead = false;
                        return Promise.reject(new Error('disk I/O error (simulated read failure)'));
                    }
                    return query(prepared);
                };
                return instance;
            }
        });

        const schemaV0 = {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' }
            },
            required: ['id', 'name']
        };
        const schemaV1 = Object.assign({}, schemaV0, {
            version: 1,
            properties: Object.assign({}, schemaV0.properties, { level: { type: 'number' } })
        });

        const name = randomToken(10);
        const db = await createRxDatabase({ name, storage });
        await db.addCollections({ heroes: { schema: schemaV0 } });
        await db.heroes.bulkInsert(
            new Array(10).fill(0).map((_, i) => ({ id: 'h' + i, name: 'Hero ' + i }))
        );
        await db.close();

        const unhandled: any[] = [];
        const onUnhandled = (err: any) => unhandled.push(err);
        process.on('unhandledRejection', onUnhandled);

        const db2 = await createRxDatabase({ name, storage });
        await db2.addCollections({
            heroes: {
                schema: schemaV1,
                autoMigrate: false,
                migrationStrategies: { 1: (doc: any) => Object.assign({}, doc, { level: 1 }) }
            }
        });
        failNextRead = true;
        const outcome = await Promise.race([
            db2.heroes.getMigrationState().migratePromise().then(
                () => 'resolved',
                () => 'rejected'
            ),
            AsyncTestUtil.wait(5000).then(() => 'pending')
        ]);
        process.off('unhandledRejection', onUnhandled);

        // The migration must settle: finish, or fail with the read error.
        assert.notStrictEqual(
            outcome,
            'pending',
            'migratePromise() did not settle within 5s; unhandled rejections: ' +
            unhandled.map(e => e && e.message).join(', ')
        );

        await db2.close();
    });
});
