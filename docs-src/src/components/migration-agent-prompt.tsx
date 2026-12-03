import React from 'react';
import { AgentPrompt } from './agent-prompt';

export type MigrationPromptData = {
    /**
     * Name of the tool that the project migrates away from.
     */
    from: string;
    /**
     * The migration task for the agent, as one or two sentences.
     */
    task: string;
};

const LLMS_TXT = 'https://rxdb.info/llms.txt';

/**
 * Keyed by the basename of the alternative article,
 * for example "pouchdb" for pouchdb-alternative.md.
 */
export const MIGRATION_PROMPTS: Record<string, MigrationPromptData> = {
    'absurd-sql': {
        from: 'absurd-sql',
        task: 'Migrate this project from absurd-sql to RxDB with the OPFS storage. Then show me the difference in write speed and in the browsers it runs in'
    },
    'apollo': {
        from: 'Apollo Client',
        task: 'Replace the Apollo Client cache in this project with RxDB and the RxDB GraphQL replication. Then show me the difference in offline support and in the queries I can run on the local data'
    },
    'aws-amplify-datastore': {
        from: 'AWS Amplify DataStore',
        task: 'Migrate this project from AWS Amplify DataStore to RxDB. Then show me how the sync works with my own backend and the difference in query capabilities'
    },
    'cloudant': {
        from: 'Cloudant',
        task: 'Migrate the client of this project from PouchDB and Cloudant to RxDB, and keep Cloudant as the backend with the RxDB CouchDB replication. Then show me the difference in query speed and storage size'
    },
    'convex': {
        from: 'Convex',
        task: 'Migrate the client data layer of this project from Convex to RxDB. Then show me the difference in read latency and offline support'
    },
    'couchbase': {
        from: 'Couchbase',
        task: 'Migrate the client data layer of this project from Couchbase to RxDB. Then show me the difference in offline support and in the JavaScript runtimes it runs in'
    },
    'couchdb': {
        from: 'CouchDB',
        task: 'Replace the direct CouchDB calls in this project with a local RxDB database that syncs with CouchDB over the RxDB CouchDB replication. Then show me the difference in read latency and offline support'
    },
    'dexie': {
        from: 'Dexie.js',
        task: 'Migrate this project from Dexie.js to RxDB with the Dexie.js storage. Then show me the difference in schema validation, reactive queries and replication options'
    },
    'ditto': {
        from: 'Ditto',
        task: 'Migrate this project from Ditto to RxDB. Then show me how the sync works with my own backend and the difference in the JavaScript runtimes it runs in'
    },
    'electricsql': {
        from: 'ElectricSQL',
        task: 'Migrate the client data layer of this project from ElectricSQL to RxDB. Then show me the difference in offline writes and conflict handling'
    },
    'firebase-realtime-database': {
        from: 'Firebase Realtime Database',
        task: 'Migrate this project from the Firebase Realtime Database to RxDB. Then show me the difference in query capabilities, offline support and read latency'
    },
    'firestore': {
        from: 'Firestore',
        task: 'Migrate the client data layer of this project from the Firestore SDK to RxDB, and keep Firestore as the backend with the RxDB Firestore replication. Then show me the difference in read latency and in the number of billed Firestore reads'
    },
    'gundb': {
        from: 'GUN',
        task: 'Migrate this project from GUN to RxDB. Then show me the difference in query capabilities, schema validation and conflict handling'
    },
    'hoodie': {
        from: 'Hoodie',
        task: 'Migrate this project from Hoodie to RxDB and keep the CouchDB sync with the RxDB CouchDB replication. Then show me the difference in query speed and reactive queries'
    },
    'horizon': {
        from: 'Horizon',
        task: 'Migrate this project from Horizon and RethinkDB to RxDB with replication to my own backend. Then show me the difference in read latency and offline support'
    },
    'indexeddb': {
        from: 'IndexedDB',
        task: 'Replace the direct IndexedDB calls in this project with RxDB. Then show me the difference in code size, query speed and reactive queries'
    },
    'instantdb': {
        from: 'InstantDB',
        task: 'Migrate this project from InstantDB to RxDB. Then show me how the sync works with my own backend and the difference in offline support'
    },
    'localforage': {
        from: 'localForage',
        task: 'Migrate this project from localForage to RxDB. Then show me the difference in query capabilities and reactive updates'
    },
    'lokijs': {
        from: 'LokiJS',
        task: 'Migrate this project from LokiJS to RxDB. Then show me the difference in persistence, multi-tab support and replication options'
    },
    'lowdb': {
        from: 'lowdb',
        task: 'Migrate this project from lowdb to RxDB. Then show me the difference in query speed and write speed with a larger dataset'
    },
    'meteor': {
        from: 'Meteor',
        task: 'Replace the Meteor client data layer (Minimongo and DDP) in this project with RxDB and replication to my own backend. Then show me the difference in offline support and initial load time'
    },
    'minimongo': {
        from: 'Minimongo',
        task: 'Migrate this project from Minimongo to RxDB. Then show me the difference in persistence, offline sync and query speed'
    },
    'mongodb-realm': {
        from: 'Realm and Atlas Device Sync',
        task: 'Migrate this project from Realm and Atlas Device Sync to RxDB. Then show me how the sync works with my own backend'
    },
    'nedb': {
        from: 'NeDB',
        task: 'Migrate this project from NeDB to RxDB. Then show me the difference in query speed and in the runtimes and storages it supports'
    },
    'pouchdb': {
        from: 'PouchDB',
        task: 'Migrate this project from PouchDB to RxDB and keep the CouchDB sync with the RxDB CouchDB replication. Then show me the difference in storage size and query speed'
    },
    'powersync': {
        from: 'PowerSync',
        task: 'Migrate this project from PowerSync to RxDB. Then show me the difference in setup and in the backends I can sync with'
    },
    'replicache': {
        from: 'Replicache',
        task: 'Migrate this project from Replicache to RxDB. Then show me the difference in query capabilities and how the sync works with my backend'
    },
    'rethinkdb': {
        from: 'RethinkDB',
        task: 'Replace the RethinkDB changefeeds in this project with a local RxDB database and replication to my backend. Then show me the difference in read latency and offline support'
    },
    'signaldb': {
        from: 'SignalDB',
        task: 'Migrate this project from SignalDB to RxDB. Then show me the difference in persistence, query speed and replication options'
    },
    'sql-js': {
        from: 'sql.js',
        task: 'Migrate this project from sql.js to RxDB. Then show me the difference in persistence, query speed and bundle size'
    },
    'supabase': {
        from: 'Supabase',
        task: 'Migrate the client data layer of this project from supabase-js to RxDB, and keep Supabase as the backend with the RxDB Supabase replication. Then show me the difference in read latency and offline support'
    },
    'turso': {
        from: 'Turso',
        task: 'Migrate the client data layer of this project from Turso to RxDB. Then show me the difference in offline support in the browser and read latency'
    },
    'watermelondb': {
        from: 'WatermelonDB',
        task: 'Migrate this project from WatermelonDB to RxDB. Then show me the difference in the platforms it runs on and in the replication options'
    },
    'yjs': {
        from: 'Yjs',
        task: 'Move the structured app data of this project from Yjs documents to RxDB collections. Then show me the difference in query capabilities and storage size'
    },
};

export function getMigrationPrompt(id: string): string {
    return MIGRATION_PROMPTS[id].task + ': ' + LLMS_TXT;
}

/**
 * Agent prompt that migrates a project from another database to RxDB.
 * Usage in .md/.mdx files: <MigrationAgentPrompt id="pouchdb" />
 */
export function MigrationAgentPrompt(props: { id: string; }) {
    const data = MIGRATION_PROMPTS[props.id];
    return <div className="rxui-migration-agent-prompt" style={{ marginTop: 20, marginBottom: 20 }}>
        <AgentPrompt
            title={'Migrate from ' + data.from + ' with your agent'}
            prompt={getMigrationPrompt(props.id)}
            trackingId="docs_migration_prompt_copy"
            centered
        />
    </div>;
}
