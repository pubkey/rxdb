import { createRxDatabase, addRxPlugin } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { wrappedKeyCompressionStorage } from 'rxdb/plugins/key-compression';
import { RxDBQueryBuilderPlugin } from 'rxdb/plugins/query-builder';
import { wrappedKeyEncryptionCryptoJsStorage } from 'rxdb/plugins/encryption-crypto-js';
import { HeroSchema, MyDatabaseCollections } from './schema';

import { RxDBDevModePlugin } from 'rxdb/plugins/dev-mode';
import { RxDBCleanupPlugin } from 'rxdb/plugins/cleanup';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';

addRxPlugin(RxDBQueryBuilderPlugin);
addRxPlugin(RxDBDevModePlugin);
addRxPlugin(RxDBCleanupPlugin);

const _create = async () => {
  const database = await createRxDatabase<MyDatabaseCollections>({
    name: 'rxdbdemo',
    storage: wrappedValidateAjvStorage({
      storage: wrappedKeyEncryptionCryptoJsStorage({
        storage: wrappedKeyCompressionStorage({
          storage: getRxStorageLocalstorage(),
        }),
      })
    }),
    password: 'foooooobaaaaar',
    multiInstance: true
  });
  await database.addCollections({ heroes: { schema: HeroSchema } });
  return database;
};

let dbPromise: ReturnType<typeof _create> | undefined;
export const db = () => dbPromise ? dbPromise : (dbPromise = _create());
