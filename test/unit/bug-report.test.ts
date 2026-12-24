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
import { firstValueFrom } from 'rxjs';
import config from './config.ts';
import {
    createPromiseWithResolvers,
    createRxDatabase,
    randomToken
} from '../../plugins/core/index.mjs';
import { schemas } from '../../plugins/test-utils/index.mjs';

describe('bug-report.test.js', () => {
    it('closes storage that finishes opening after the database closes during addCollections()', async () => {
        const storage = config.storage.getStorage();
        const release = createPromiseWithResolvers<void>();
        let secondClosed = false;
        let closeSecond: (() => Promise<void>) | undefined;
        const db = await createRxDatabase({
            name: randomToken(10),
            multiInstance: false,
            eventReduce: false,
            storage: {
                ...storage,
                async createStorageInstance(params) {
                    const instance = await storage.createStorageInstance(params);
                    if (params.collectionName === 'second') {
                        const close = instance.close.bind(instance);
                        closeSecond = instance.close = async () => {
                            await close();
                            secondClosed = true;
                        };
                        await release.promise;
                    }
                    return instance;
                }
            }
        });

        const firstAdded = firstValueFrom(db.collections$);
        const adding = db.addCollections({
            first: { schema: schemas.simpleHuman },
            second: { schema: schemas.simpleHuman }
        });
        try {
            await Promise.race([
                firstAdded,
                adding.then(() => assert.fail('addCollections() finished before the second storage was released'))
            ]);
            await db.close();
            release.resolve();
            await Promise.allSettled([adding]);
            assert.strictEqual(secondClosed, true, 'The second storage instance is still open');
        } finally {
            release.resolve();
            await Promise.allSettled([adding]);
            await db.close();
            await db.collections.second?.close();
            if (!secondClosed) {
                await closeSecond?.();
            }
        }
    });
});
