import express from 'express';
import * as path from 'path';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import cors from 'cors';
import { PubSub } from 'graphql-subscriptions';
import { buildSchema, execute, subscribe } from 'graphql';
import { WebSocketServer } from 'ws';


import { useServer } from 'graphql-ws/use/ws';
import { createServer } from 'http';

import {
    GRAPHQL_PORT,
    GRAPHQL_PATH,
    GRAPHQL_SUBSCRIPTION_PORT,
    GRAPHQL_SUBSCRIPTION_PATH,
    graphQLGenerationInput,
    heroSchema,
    JWT_BEARER_TOKEN,
} from '../shared.js';

import { graphQLSchemaFromRxSchema } from 'rxdb/plugins/replication-graphql';

import { lastOfArray } from 'rxdb';

const __dirname = import.meta.dirname;

function log(msg) {
    const prefix = '# GraphQL Server: ';
    if (typeof msg === 'string') {
        console.log(prefix + msg);
    } else {
        console.log(prefix + JSON.stringify(msg, null, 2));
    }
}

function sortByUpdatedAtAndPrimary(a, b) {
    if (a.updatedAt > b.updatedAt) return 1;
    if (a.updatedAt < b.updatedAt) return -1;

    if (a.updatedAt === b.updatedAt) {
        if (a.id > b.id) return 1;
        if (a.id < b.id) return -1;
        else return 0;
    }
}

/**
 * Returns true if the request is authenticated
 * throws if not.
 * In a real world app you would parse and validate the bearer token.
 * @link https://graphql.org/graphql-js/authentication-and-express-middleware/
 */
export function authenticateRequest(request) {
    const authHeader = request.header('authorization');
    const splitted = authHeader.split(' ');
    const token = splitted[1];
    validateBearerToken(token);
}

export function validateBearerToken(token) {
    if (token === JWT_BEARER_TOKEN) {
        return true;
    } else {
        console.log('token not valid ' + token);
        throw new Error('not authenticated');
    }
}

/**
 * Throws if the document cannot be stored by the clients.
 * Fields that are not in the schema are already rejected by the GraphQL input type.
 */
export function validateHero(doc) {
    if (doc.id.length > heroSchema.properties.id.maxLength) {
        throw new Error('id is longer than ' + heroSchema.properties.id.maxLength + ' characters');
    }
}

/**
 * Returns true if both states have the same values.
 * The updatedAt field is set by the server, so it is not compared.
 */
function isEqualState(a, b) {
    return a.name === b.name &&
        a.color === b.color &&
        !!a.deleted === !!b.deleted;
}

export async function run() {
    let documents = [];
    let lastUpdatedAt = 0;
    const app = express();

    /**
     * In this example we generate the GraphQL schema from the RxDB schema.
     * Of course you could also write it by hand or extend and existing one.
     */
    const generatedSchema = graphQLSchemaFromRxSchema(graphQLGenerationInput);
    const graphQLSchema = generatedSchema.asString;

    console.log('Server side GraphQL Schema:');
    console.log(graphQLSchema);
    const schema = buildSchema(graphQLSchema);

    const pubsub = new PubSub();

    // The root provides a resolver function for each API endpoint
    const root = {
        pullHero: (args, context) => {
            log('## pullHero()');
            log(args);
            authenticateRequest(context.request);

            const lastId = args.checkpoint ? args.checkpoint.id : '';
            const minUpdatedAt = args.checkpoint ?
                args.checkpoint.updatedAt :
                0;

            // sorted by updatedAt and primary
            const sortedDocuments = documents.sort(sortByUpdatedAtAndPrimary);

            // only return where updatedAt >= minUpdatedAt
            const filterForMinUpdatedAtAndId = sortedDocuments.filter((doc) => {
                if (!args.checkpoint) {
                    return true;
                }
                if (doc.updatedAt < minUpdatedAt) {
                    return false;
                }
                if (doc.updatedAt > minUpdatedAt) {
                    return true;
                }
                if (doc.updatedAt === minUpdatedAt) {
                    if (doc.id > lastId) {
                        return true;
                    } else {
                        return false;
                    }
                }
            });

            // apply limit
            const limitedDocs = filterForMinUpdatedAtAndId.slice(0, args.limit);

            const last = lastOfArray(limitedDocs);
            const ret = {
                documents: limitedDocs,
                checkpoint: last ?
                    {
                        id: last.id,
                        updatedAt: last.updatedAt,
                    } :
                    {
                        id: lastId,
                        updatedAt: minUpdatedAt,
                    },
            };
            console.log('pullHero() ret:');
            console.log(JSON.stringify(ret, null, 4));
            return ret;
        },
        pushHero: (args, context) => {
            log('## pushHero()');
            log(args);
            authenticateRequest(context.request);

            const rows = args.heroPushRow;

            /**
             * Reject documents that the clients cannot store.
             * In a real world app you would validate the full document,
             * for example with a JSON Schema validator like ajv.
             */
            rows.forEach((row) => {
                validateHero(row.newDocumentState);
            });

            const lastCheckpoint = {
                id: '',
                updatedAt: 0,
            };

            const conflicts = [];

            const writtenDocs = [];
            rows.forEach((row) => {
                const docId = row.newDocumentState.id;
                const docCurrentMaster = documents.find((d) => d.id === docId);

                /**
                 * Detect conflicts.
                 * The write is a conflict when the document exists on the server
                 * and the client does not know its current state.
                 * Deleted documents are kept on the server, so they cause conflicts too.
                 */
                if (
                    docCurrentMaster &&
                    (
                        !row.assumedMasterState ||
                        !isEqualState(docCurrentMaster, row.assumedMasterState)
                    )
                ) {
                    conflicts.push(docCurrentMaster);
                    return;
                }

                /**
                 * The server sets updatedAt on each write and ignores the value of the client,
                 * so that each write moves the document to the end of the sort order
                 * and a client cannot hide later writes with an updatedAt in the future.
                 */
                const doc = Object.assign({}, row.newDocumentState, {
                    updatedAt: Math.max(Date.now(), lastUpdatedAt + 1)
                });
                lastUpdatedAt = doc.updatedAt;
                documents = documents.filter((d) => d.id !== doc.id);
                documents.push(doc);

                lastCheckpoint.id = doc.id;
                lastCheckpoint.updatedAt = doc.updatedAt;
                writtenDocs.push(doc);
            });

            if (writtenDocs.length > 0) {
                pubsub.publish('streamHero', {
                    streamHero: {
                        documents: writtenDocs,
                        checkpoint: lastCheckpoint,
                    },
                });
            }

            console.log('## current documents:');
            console.log(JSON.stringify(documents, null, 4));
            console.log('## conflicts:');
            console.log(JSON.stringify(conflicts, null, 4));

            return conflicts;
        },
        streamHero: (args) => {
            log('## streamHero()');

            console.dir(args);
            const authHeaderValue = args.headers.Authorization;
            const bearerToken = authHeaderValue.split(' ')[1];

            validateBearerToken(bearerToken);

            return pubsub.asyncIterableIterator('streamHero');
        },
    };

    // server multitab.html - used in the e2e test
    app.use('/static', express.static(path.join(__dirname, '/static')));

    // Setup Apollo Server
    const apolloServer = new ApolloServer({
        schema,
        rootValue: root,
    });

    await apolloServer.start();

    // Apply Apollo middleware with authentication context
    app.use(
        GRAPHQL_PATH,
        cors(),
        express.json(),
        expressMiddleware(apolloServer, {
            context: async ({ req }) => {
                // Pass the request so resolvers can access authentication
                return { request: req };
            },
        })
    );

    app.listen(GRAPHQL_PORT, function () {
        log(
            'Started graphql-endpoint at http://localhost:' +
            GRAPHQL_PORT +
            GRAPHQL_PATH
        );
    });

    const appSubscription = express();
    appSubscription.use(cors);
    const serverSubscription = createServer(appSubscription);
    serverSubscription.listen(GRAPHQL_SUBSCRIPTION_PORT, () => {
        log(
            'Started graphql-subscription endpoint at http://localhost:' +
            GRAPHQL_SUBSCRIPTION_PORT +
            GRAPHQL_SUBSCRIPTION_PATH
        );
        const wsServer = new WebSocketServer({
            server: serverSubscription,
            path: GRAPHQL_SUBSCRIPTION_PATH,
        });

        const subServer = useServer(
            {
                schema,
                execute,
                subscribe,
                roots: {
                    subscription: {
                        streamHero: root.streamHero,
                    },
                },
            },
            wsServer
        );
        return subServer;
    });

    // comment this in for testing of the subscriptions
    /* setInterval(() => {
        const flag = new Date().getTime();
        pubsub.publish('streamHero', {
            streamHero: {
                documents: [{
                    id: 'foobar-' + flag,
                    name: 'name-' + flag,
                    color: 'green',
                    updatedAt: flag,
                    deleted: false
                }],
                checkpoint: {
                    id: 'foobar-' + flag,
                    updatedAt: flag
                },
            },
        });
        console.log('published streamHero ' + flag);
    }, 1000); */
}

run();
