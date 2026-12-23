/**
 * Runs the replication endpoint tester against the GraphQL server of this example.
 * Run it with 'npm run test:endpoint', which also starts the server.
 * @link https://rxdb.info/replication-endpoint-tester.html
 */
import { createRxDatabase, randomToken } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import {
    pullQueryBuilderFromRxSchema,
    pushQueryBuilderFromRxSchema,
    pullStreamBuilderFromRxSchema,
    replicateGraphQL
} from 'rxdb/plugins/replication-graphql';
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString
} from 'rxdb/plugins/replication-endpoint-tester';

import {
    GRAPHQL_PORT,
    GRAPHQL_PATH,
    GRAPHQL_SUBSCRIPTION_PORT,
    GRAPHQL_SUBSCRIPTION_PATH,
    heroSchema,
    graphQLGenerationInput,
    JWT_BEARER_TOKEN
} from '../shared.js';

const batchSize = 50;

async function run() {
    const db = await createRxDatabase({
        name: 'endpoint-tester',
        storage: getRxStorageMemory()
    });
    await db.addCollections({
        hero: {
            schema: heroSchema
        }
    });

    /**
     * The replication is used to get the pull and push handlers that talk to the server.
     * It is started so that the pull.stream$ is connected to the websocket of the server.
     */
    const replicationState = replicateGraphQL({
        replicationIdentifier: 'endpoint-tester',
        collection: db.hero,
        url: {
            http: 'http://localhost:' + GRAPHQL_PORT + GRAPHQL_PATH,
            ws: 'ws://localhost:' + GRAPHQL_SUBSCRIPTION_PORT + GRAPHQL_SUBSCRIPTION_PATH
        },
        headers: {
            Authorization: 'Bearer ' + JWT_BEARER_TOKEN
        },
        push: {
            batchSize,
            queryBuilder: pushQueryBuilderFromRxSchema('hero', graphQLGenerationInput.hero)
        },
        pull: {
            batchSize,
            queryBuilder: pullQueryBuilderFromRxSchema('hero', graphQLGenerationInput.hero, batchSize),
            streamQueryBuilder: pullStreamBuilderFromRxSchema('hero', graphQLGenerationInput.hero)
        },
        live: true,
        deletedField: 'deleted'
    });

    await replicationState.awaitInitialReplication();

    /**
     * The tester gets the same handlers, modifiers and deletedField
     * as the replication, so it sends the same requests as the clients.
     */
    const report = await testReplicationEndpoint({
        schema: heroSchema,
        deletedField: replicationState.deletedField,
        pull: {
            handler: replicationState.pull.handler,
            stream$: replicationState.pull.stream$,
            modifier: replicationState.pull.modifier,
            batchSize
        },
        push: {
            handler: replicationState.push.handler,
            modifier: replicationState.push.modifier
        },
        createDocument: () => ({
            id: randomToken(12),
            name: 'alice',
            color: 'red',
            updatedAt: 0
        }),
        modifyDocument: doc => ({
            ...doc,
            name: doc.name + '-modified'
        }),
        serverFields: ['updatedAt'],
        skipChecks: [
            /**
             * The push query builder only sends the fields of the schema
             * so a field that is not in the schema never reaches the server.
             */
            'push-reject-unknown-field'
        ]
    });

    console.log(replicationEndpointTestReportToString(report));
    await replicationState.cancel();
    await db.close();
    if (!report.ok) {
        process.exit(1);
    }
    process.exit(0);
}

run().catch(err => {
    console.error(err);
    process.exit(1);
});
