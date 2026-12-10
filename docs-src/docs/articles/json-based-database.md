---
title: JSON-Based Databases - JSON vs SQL, Document Stores, and JSON Columns
slug: json-based-database.html
description: What a JSON-based database is, how it differs from a JSON file and from SQL tables, how PostgreSQL, MySQL, SQLite and MongoDB store JSON, and how RxDB stores JSON documents on the client.
image: /headers/json-based-database.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# JSON-Based Databases

A JSON-based database stores each record as a JSON document instead of a row in a table. A document can contain nested objects and arrays, so one record holds data that a relational database would spread over several tables. Most JSON-based databases are NoSQL document stores like MongoDB, CouchDB, or [RxDB](/). Relational databases like PostgreSQL, MySQL, and SQLite can store JSON as well, in a column next to their normal columns.

This page explains the difference between a JSON file and a database, compares JSON documents with SQL tables, shows how the common databases store JSON, and shows how RxDB stores JSON documents inside of a JavaScript app.

<CenteredImage src="/files/no-sql.png" alt="NoSQL" width={100} height={100} />

## What JSON Is

JSON is a text format for data. It is defined in [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259) from December 2017, which states: "JSON can represent four primitive types (strings, numbers, booleans, and null) and two structured types (objects and arrays)." There is no date type, no binary type, and no reference from one document to another. A database that stores JSON has to add these things on top, or leave them to the application.

## JSON vs. Database: Why a Plain JSON File is a Problem {#json-vs-database---why-a-plain-json-text-file-is-a-problem}

JSON is a data format. A database is a system that stores, indexes, and queries data. The two are not alternatives, because a database can use JSON as its format. The real comparison is between a plain JSON file and a database.

Storing the whole state of an app in one JSON file works for a config file or a few hundred records. It stops working when the data grows:

| | Plain JSON file | Database |
| --- | --- | --- |
| Read one record | Parse the whole file | Read one record by its key |
| Find records by a field | Scan every record | Use an index |
| Change one record | Rewrite the whole file | Write one record |
| Two writers at the same time | The last write overwrites the other | Transactions or revisions |
| Crash during a write | The whole file can be broken | The write is atomic |
| Memory | The whole file is in memory | Only what the query returns |

The same is true for a JSON string in [localStorage](./localstorage.md). Each change stringifies and writes the full dataset again.

## JSON Documents vs. SQL Tables {#why-json-based-databases-are-typically-nosql}

| | JSON document database (NoSQL) | Relational database (SQL) |
| --- | --- | --- |
| Unit of data | Document with nested objects and arrays | Row with flat columns |
| Schema | Optional or defined per collection | Required per table |
| Related data | Embedded in the document | Other tables, combined with joins |
| Query language | Query objects or an API of the database | SQL |
| Schema changes | New fields can be added per document | `ALTER TABLE` migration |
| Constraints | Mostly in the application | Foreign keys, unique, check |
| Fits | Data that is read and written as one object | Many relations and aggregations |

JSON-based databases are mostly NoSQL because of the first row. A document already is the nested structure that the application code works with. A user with an address and a list of orders is one document, where a relational schema needs three tables and two joins to build the same object. Frontend frameworks like [React](./react-database.md), [Vue](./vue-database.md), or [Angular](./angular-database.md) keep their state as nested objects, so a document maps to the state without a conversion step.

The flexibility has a price. When each document can have different fields, the checks move into the application code. Most document databases therefore add an optional schema, and using it is recommended.

## When to Prefer SQL Instead of JSON {#when-to-prefer-sql-instead-of-jsonnosql}

Neither model is better in general. Prefer a relational schema when one of these points applies:

1. **Many relations.** Many-to-many relationships that cannot be embedded in one document are easier to query with joins.
2. **Constraints in the database.** Foreign keys, unique constraints, and triggers enforce rules that a document store leaves to the application.
3. **Analytical queries.** Groupings and aggregations over many tables are what SQL engines are built for.
4. **Existing systems.** When the rest of the company already runs on a relational schema, a second data model adds work.
5. **Transactions over many records.** Relational engines have mature multi-statement transactions.

Prefer JSON documents when the data is read and written as whole objects, when the structure changes often, or when the data has to be [synced to clients](../replication.md) and used [offline](../offline-first.md).

## How Databases Store JSON {#storing-json-in-traditional-sql-databases}

| Database | Type | How JSON is stored | Limit of one document |
| --- | --- | --- | --- |
| [MongoDB](https://www.mongodb.com/docs/manual/core/document/) | Document store, server | BSON, a binary representation of JSON with more data types | 16 mebibytes, 100 levels of nesting |
| [PostgreSQL](https://www.postgresql.org/docs/current/datatype-json.html) | Relational, server | `json` (exact copy of the text) or `jsonb` (decomposed binary format) | not stated on the linked page |
| [MySQL](https://dev.mysql.com/doc/refman/8.4/en/json.html) | Relational, server | Native `JSON` type in an internal binary format | Value of `max_allowed_packet` |
| [SQLite](https://www.sqlite.org/json1.html) | Relational, embedded | Ordinary text, or a JSONB blob since version 3.45.0 | not stated on the linked page |
| [RxDB](/) | Document store, client | JSON documents in a browser or device storage | Depends on the [storage](../rx-storage.md) |

The sources are the linked documentation pages, checked on December 10, 2026.

### JSON Columns in PostgreSQL

PostgreSQL has two JSON types. The documentation describes the difference: "The `json` data type stores an exact copy of the input text", while "`jsonb` data is stored in a decomposed binary format". This makes `jsonb` "slightly slower to input due to added conversion overhead" and "significantly faster to process, since no reparsing is needed". Fields inside of a `jsonb` column can be indexed with a GIN index.

To add JSON documents to an existing relational schema, add a `jsonb` column to the table:

```sql
ALTER TABLE products ADD COLUMN details JSONB;

UPDATE products
SET details = '{"brand": "BrandX", "features": ["Touchscreen", "SSD"]}'
WHERE id = 1;

-- query a field inside of the JSON
SELECT name FROM products WHERE details->>'brand' = 'BrandX';

-- index the JSON for containment queries
CREATE INDEX products_details_idx ON products USING GIN (details);
```

A common pattern is to keep stable fields with relations in normal columns and to put the fields that vary per record into one JSON column. The fixed columns keep their constraints, and the JSON column takes the flexible part.

### JSON Columns in MySQL

MySQL has a native `JSON` type. The value is validated when it is written and stored in an internal binary format, so the server can read one field without parsing the whole text. The size of one document is limited by the `max_allowed_packet` system variable.

### Storing JSON in SQLite {#storing-json-in-sqlite}

<center>
    <img src="../files/icons/sqlite_text.svg" alt="SQLite" width="140" height="66" className="img-padding" loading="lazy" />
</center>

SQLite has no JSON column type. Its documentation states: "SQLite stores JSON as ordinary text." The JSON functions and the `->` and `->>` operators are built in by default since version 3.38.0 from February 22, 2022. Since version 3.45.0 from January 15, 2024, SQLite can also keep the parsed form of a JSON value in a blob, which it calls JSONB.

```sql
CREATE TABLE products (id INTEGER PRIMARY KEY, details TEXT);

INSERT INTO products (details)
VALUES ('{"brand": "BrandX", "features": ["Touchscreen", "SSD"]}');

SELECT id FROM products WHERE details->>'brand' = 'BrandX';
```

RxDB uses this approach in its [SQLite storage](../rx-storage-sqlite.md) <PremiumIcon />, where each document is stored as JSON in a SQLite table.

<RxdbLogo alt="JavaScript JSON Database" />

## RxDB: A JSON Database for JavaScript Apps {#rxdb-a-json-focused-database-for-javascript-apps}

The databases above run on a server, or they are embedded with an SQL interface. [RxDB](/) is a JSON document database that runs inside of the JavaScript app itself: in the browser, in [React Native](../react-native-database.md), in [Electron](../electron-database.md), and in [Node.js](../nodejs-database.md). The app reads and writes local JSON documents, and the [Sync Engine](../replication.md) replicates them with a backend.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const db = await createRxDatabase({
  name: 'shop',
  storage: getRxStorageLocalstorage()
});

await db.addCollections({
  products: {
    schema: {
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        brand: { type: 'string', maxLength: 100 },
        features: { type: 'array', items: { type: 'string' } }
      },
      required: ['id', 'brand'],
      indexes: ['brand']
    }
  }
});

await db.products.insert({
  id: 'laptop-1',
  brand: 'BrandX',
  features: ['Touchscreen', 'SSD']
});

// the query is a JSON object, the result updates on each change
db.products.find({ selector: { brand: 'BrandX' } }).$.subscribe(products => {
  console.log(products.length + ' products of BrandX');
});
```

What RxDB adds on top of storing JSON:

- **JSON Schema.** Each collection has a [schema](../rx-schema.md) in the [JSON Schema](https://json-schema.org/) standard. It defines the fields, the types, and the indexes. RxDB uses it to [validate](../schema-validation.md) writes and to infer the TypeScript types of the documents.
- **JSON queries.** A [query](../rx-query.md) is a JSON object in the Mango syntax that MongoDB and CouchDB use, not an SQL string.
- **Reactive results.** A query can be subscribed to. The result is emitted again when a matching document changes, from a local write or from the replication.

<CenteredImage src="../files/animations/realtime.gif" alt="realtime ui updates" width={700} height={257} />

- **Sync.** The replication plugins push and pull the documents to a backend. Writes made offline are stored locally and synced when the connection is back.
- **Key compression.** JSON repeats the field names in each document. The [key-compression plugin](../key-compression.md) replaces them with short keys before the document is stored and restores them on read:

```ts
// what your code reads and writes
const uncompressed = {
  "firstName": "Corrine",
  "lastName": "Ziemann",
  "shoppingCartItems": [
    { "productNumber": 29857, "amount": 1 },
    { "productNumber": 53409, "amount": 6 }
  ]
};

// what is stored
const compressed = {
  "|e": "Corrine",
  "|g": "Ziemann",
  "|i": [
    { "|h": 29857, "|b": 1 },
    { "|h": 53409, "|b": 6 }
  ]
};
```

## FAQ

<Faq>
<FaqItem question="What is a JSON-based database?">

A database that stores each record as a JSON document with nested objects and arrays, instead of a row with flat columns. MongoDB, CouchDB, and RxDB are JSON document databases. PostgreSQL, MySQL, and SQLite are relational databases that can also store JSON in a column.

</FaqItem>
<FaqItem question="Is JSON a database?">

No. JSON is a text format for data, defined in RFC 8259. A database stores, indexes, and queries data, and it can use JSON as the format of its records. A plain JSON file has no indexes, no partial writes, and no protection against concurrent writes.

</FaqItem>
<FaqItem question="Is JSON data considered NoSQL?">

JSON itself is only a format. Databases that use JSON documents as their data model, like MongoDB, CouchDB, or RxDB, are NoSQL document stores. JSON stored in a `jsonb` column of PostgreSQL is still part of an SQL database.

</FaqItem>
<FaqItem question="Can document databases store nested JSON data?">

Yes, that is their main feature. A document can contain objects and arrays inside of each other. MongoDB allows up to 100 levels of nesting and 16 mebibytes per document. Fields inside of nested objects can be queried and indexed.

</FaqItem>
<FaqItem question="How do I add JSON documents to an existing relational database?">

Add a JSON column to the table. In PostgreSQL use the `jsonb` type, in MySQL the `JSON` type, and in SQLite a text column with the built-in JSON functions. Keep the fields with relations and constraints in normal columns and put the flexible fields into the JSON column.

</FaqItem>
<FaqItem question="Which databases support schema-less JSON documents?">

MongoDB and CouchDB store JSON documents without a required schema. PostgreSQL, MySQL, and SQLite accept any valid JSON inside of a JSON column. RxDB stores JSON documents on the client and requires a JSON Schema per collection, which it uses for validation, indexes, and TypeScript types.

</FaqItem>
<FaqItem question="What is the best database for storing JSON documents?">

It depends on where the data lives. On a server, a document store like MongoDB fits data that is read and written as whole documents, and PostgreSQL with `jsonb` fits a mix of relational and JSON data. Inside of a browser or mobile app, a client-side database like RxDB stores the JSON documents on the device and syncs them with the server.

</FaqItem>
<FaqItem question="What are the advantages of JSON Schema as a database schema format?">

[JSON Schema](https://json-schema.org/) is a machine-readable standard, and the schema is JSON itself. A database can read it at runtime to validate writes and to create indexes. RxDB also uses it to infer TypeScript types and to compress the keys of the documents.

</FaqItem>
</Faq>

## Follow Up

- Read the related article about [RxDB as a JSON database](./json-database.md).
- Compare the storage options in the browser in [localStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md).
- Learn how the [RxDB schema](../rx-schema.md) and [queries](../rx-query.md) work.
- Start with the [RxDB Quickstart](../quickstart.md).
- The source code and the [examples](https://github.com/pubkey/rxdb/tree/master/examples) are on [GitHub](/code/).
