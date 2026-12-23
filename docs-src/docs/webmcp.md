---
title: How Local-First and WebMCP make your app accessible to agents
slug: webmcp.html
description: Learn how pairing local-first databases with WebMCP gives AI Agents direct, schema-validated NoSQL access to your application data without brittle DOM scraping.
image: /headers/webmcp.jpg
---

import {Steps} from '@site/src/components/steps';
import {VideoBox} from '@site/src/components/video-box';
import {Tabs} from '@site/src/components/tabs';
import {QuoteBlock} from '@site/src/components/quoteblock';
import {BetaBlock} from '@site/src/components/beta-block';
import {Faq, FaqItem} from '@site/src/components/faq';

# How Local-First and WebMCP make your app accessible to agents

Over the past few years, the **[Local-First](./articles/local-first-future.md) architecture** has emerged as a new standard for building fast, offline-capable applications. Now, the long-awaited introduction of **WebMCP** makes local-first even more useful. By keeping data local, AI Agents can access, query, and mutate application states instantaneously on the client side, bypassing the latency and security vulnerabilities of traditional cloud APIs.

> WebMCP provides a formalized machine interface alongside the human interface.

## What is WebMCP?

[WebMCP](https://webmachinelearning.github.io/webmcp/) (Web Model Context Protocol) is an experimental browser API that allows your web application to seamlessly expose "tools" for AI Agents. WebMCP is an adaptation of the Model Context Protocol (MCP) standardized for use within web browsers, currently incubated through the W3C Web Machine Learning community group.

When an AI Agent is active, it can discover these tools and call them programmatically with arguments as defined by a strict JSON Schema, via the `document.modelContext` API.

```ts
// Example: Registering a simple WebMCP tool natively
document.modelContext.registerTool({
    name: 'get_weather',
    description: 'Returns the current weather for a city',
    inputSchema: {
        type: 'object',
        properties: {
            city: { type: 'string' }
        },
        required: ['city']
    },
    execute: async (params) => {
        const response = await fetch(`/api/weather?city=${params.city}`);
        return response.json();
    }
});
```

## The End of Scraping

WebMCP transforms the browser from a visual document viewer into a semantic capability surface.

For years, automation and AI have relied on simulating human inputs: guessing CSS class names `.button-primary`, parsing accessibility trees, and breaking whenever a layout changes. This "pixels-as-APIs" approach is slow, brittle, and highly token-dependent.

WebMCP provides a formalized machine interface alongside the human interface. By exposing deterministic, schema-validated tools, WebMCP closes the execution gap. AI Agents no longer guess how to interact with an application; they are given a precise contract defining exactly what operations are available and what payloads they accept. 


<QuoteBlock
  author="rand42"
  year="2026"
  sourceLink="https://news.ycombinator.com/item?id=47213538"
>I personally think these AI agents are inevitable. Like we adapted to Mobile from Desktop, its time to build websites and services for AI agents.</QuoteBlock>



## Benefits of WebMCP

WebMCP introduces massive structural advantages over traditional browser automation:
- **Token Efficiency**: Providing structured JSON schemas to LLMs requires far fewer tokens than dumping raw DOM layout elements or accessibility trees into the prompt context.
- **Bypass Bot Protection**: Rather than forcing AI to use brittle DOM-scraping (like Selenium) that triggers CAPTCHAs or Cloudflare blocks, WebMCP gives them a sanctioned, highly-structured "front door" API.
- **Better Understanding**: The agent does not have to arbitrarily parse pixels or DOM layouts. Instead, it works directly on the deterministic data structures it receives.
- **Less Hallucination**: Because the agent receives exact data with high precision rather than inferring state from a UI, it is significantly less prone to hallucinating facts.
- **Access Control**: Developers have granular control over exactly what an agent can and cannot do by explicitly defining and exposing only specific WebMCP tools.


<center>
<br />
<VideoBox videoId="d2B009ZTDxY" uploadDate="2026-02-18" title="Expose your apps to AI with WebMCP" duration="1:46" />
<br />
<br />
</center>

## Why Local-First and RxDB work great with WebMCP

WebMCP is uniquely powerful when paired with [local-first](./articles/local-first-future.md) databases like RxDB:
- **Unlimited Options**: Traditional websites must code a specific WebMCP tool for every possible action (e.g. `getProductsByPrice`, `searchProductsByColor`, `additemToCart`). By exposing a local-first database, the AI Agent has unlimited generic query and mutation options mathematically bound only by your schema.
- **Zero Latency**: Agents query data instantly from the [local database](./articles/local-database.md) on the user's device.
- **Offline Capable**: Because the data and the API are local, AI Agents can assist users completely offline.
- **Privacy First**: Sensitive user data can stay on the device while still being queryable by the on-device AI model.
- **Direct Access**: Agents can bypass the UI entirely and find exactly what they need with basic NoSQL queries.
- **LLM-Friendly NoSQL**: Writing NoSQL query objects (like [Mongo-style queries](./rx-query.md)) is significantly easier and more deterministic for LLMs to generate and validate than orchestrating complex, string-based SQL JOIN queries.
- **Native JSONSchema**: WebMCP relies entirely on JSONSchema to define tools and parameters. Because [RxDB schemas are *already* written in JSONSchema](./rx-schema.md), there is zero translation overhead, meaning the agent receives the exact structural contract it expects.


<RxdbLogo alt="JavaScript Browser Database" />


### Example Use Cases

Exposing your local database to AI agents unlocks new user experiences beyond what is possible with traditional websites.

**Online Shop**

An AI Agent searches your local catalog for items based on complex criteria, such as "Find all in-stock items cheaper than $50 that have a blue color". The agent can issue a highly efficient NoSQL query via WebMCP to retrieve all in-stock items under $50, and then seamlessly read through the returned JSON block to filter out the blue ones using its own internal LLM reasoning. Without a local-first database, developers would have to manually implement and maintain specific server-side WebMCP endpoints (e.g., `getItemsUnder50`) for every possible filtering combination the user might ask for, or expose a dynamic endpoint which queries the backend database but has unpredictable performance risks and massive security problems.

**Grocery Shopping List**

An agent can manage your list by using WebMCP modification tools in real time. If a user says "Move all drinks from Shop A to Shop B", the AI first uses `rxdb_query` to find all items categorized as drinks assigned to Shop A. It then uses the `rxdb_upsert` tool to update those specific documents to belong to Shop B. Alternatively, if a user says "Add everything I need to bake a cheesecake", the AI determines the ingredients and uses the `rxdb_insert` tool multiple times to instantly populate the local UI with the new shopping items, and `rxdb_delete` to remove items when the user says "I already have butter".

**Geotracking App**

Using the [RxDB continuous queries and observables](./reactivity.md) (`rxdb_wait_changes`), an agent monitors live tracking data to notify the user when a specific object starts moving.


## The RxDB WebMCP Plugin

RxDB provides a plugin `rxdb/plugins/webmcp` that lets you expose your collections to WebMCP with just a single function call.

The plugin dynamically reads your RxDB schema to assemble a prompt description and the tool's `inputSchema` so the AI knows exactly what data shapes are available and how to query them. It automatically registers the following WebMCP tools for each tracked collection:

**Read Operations**:
- `rxdb_query`: Run complex NoSQL queries against the local database.
- `rxdb_count`: Count the number of documents matching a specific query.
- `rxdb_changes`: Fetch the replication changestream since a given checkpoint. Deleted documents are returned with `_deleted: true`.
- `rxdb_wait_changes`: Listen to live UI updates by pausing until a document of the collection is written.

**Write Operations**:
- `rxdb_insert`: Insert new documents into the local collection.
- `rxdb_upsert`: Overwrite existing documents or insert them if they don't exist.
- `rxdb_delete`: Remove items from the local database by ID.

:::note
State-modifying tools like insert/upsert/delete can be disabled via the [`readOnly`](#readonly-default-false) option.
:::

The full name of each tool is `rxdb_<tool>_<database>.<collection>.<schemaVersion>`. For example the query tool of the collection `todos` in the database `mydb` is named `rxdb_query_mydb.todos.0`. The database name, the collection name, and the schema version are joined with a dot because a dot cannot be part of a database or collection name. This ensures that two different collections never get the same tool names, even when their names contain underscores. When `registerWebMCP()` is called a second time for the same collection at the same registry, it throws the error [`WMCP2`](./errors.md#WMCP2) and registers nothing.

### Quick Start

<Steps>

#### Add the plugin

First, ensure the plugin is added to your RxDB configuration:

```ts
import { addRxPlugin } from 'rxdb';
import { RxDBWebMCPPlugin } from 'rxdb/plugins/webmcp';

addRxPlugin(RxDBWebMCPPlugin);
```

#### Create a database

First, initialize your [RxDatabase](./rx-database.md) instance:

```ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage()
});
```

#### Add a Collection

Next, [add a collection](./rx-collection.md) with a simple schema. Providing an accurate schema is critical because the AI agent will use this exact schema to understand your data shape:

```ts
await myDatabase.addCollections({
    todos: {
        schema: {
            title: 'Todo App Schema',
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string', description: 'The todo title' },
                done: { type: 'boolean', default: false }
            },
            required: ['id', 'name', 'done']
        }
    }
});
```

#### Register Collections

Finally, activate WebMCP on the whole database or specific collections:

```ts
// Expose all collections in the DB to WebMCP
myDatabase.registerWebMCP();

// Or expose only a specific collection:
myDatabase.collections.todos.registerWebMCP();
```

`myDatabase.registerWebMCP()` only exposes the collections that you have added. The internal collection of an [RxState](./rx-state.md) is not exposed, because a write that does not go through the RxState would corrupt the state.

</Steps>


### Options

The `registerWebMCP` method accepts an optional object:

#### `readOnly` (default: `false`)

By default, WebMCP allows modifier tools.
If you explicitly want the agent to only be able to query the database, enable `readOnly`. 

```ts
myDatabase.registerWebMCP({
    readOnly: true 
});
```

This skips registering `rxdb_insert`, `rxdb_upsert`, and `rxdb_delete` tools.

#### `awaitReplicationsInSync` (default: `true`)

Because [replications](./replication.md) pull remote data into the local RxDB asynchronously, an AI Agent's query might miss data if a replication is still catching up. By default, all WebMCP tools except `rxdb_wait_changes` await (`awaitInSync()`) all running replications for that collection before they run.

Set this to `false` if you want to allow tool calls without waiting for replication to be in sync.

```ts
myDatabase.registerWebMCP({
    awaitReplicationsInSync: false
});
```

:::warning
If the application is offline and the replication is configured to retry infinitely, querying WebMCP with this option enabled may hang indefinitely while awaiting replication sync. Use wisely.
:::


#### `modelContext` (default: `document.modelContext`)

The tools are registered at the WebMCP registry of the current document. When you need them registered at the registry of another document, for example an iframe, pass that registry directly.

```ts
myDatabase.registerWebMCP({
    modelContext: myIframe.contentDocument.modelContext
});
```

When this option is not set, `document.modelContext` is used with a fallback to `navigator.modelContext` for browsers that still expose the older entrypoint.

### Logs and Errors

Both `registerWebMCP` methods (`myDatabase.registerWebMCP()` and `myDatabase.collections.todos.registerWebMCP()`) return an object containing two RxJS Subjects: `log$` and `error$`.

You can subscribe to these to monitor the AI agent's actions:

```ts
const { log$, error$ } = myDatabase.registerWebMCP();

log$.subscribe(info => {
    // Log all tool calls, arguments, and responses
    console.log('WebMCP Agent Action', info);
});

error$.subscribe(err => {
    // Audit failed tool executions
    console.error('WebMCP Agent Error', err);
});
```

### Pro Tip: Schema Descriptions for Better LLM Results

Because WebMCP sends your collection's [JSON schema](./rx-schema.md) directly to the AI Agent, the LLM uses the schema to understand the data model. 
Providing detailed, highly accurate descriptions for your properties significantly improves the LLM's ability to construct valid and precise queries.

<Tabs>

#### Bad Example

```ts
const todoSchema = {
    version: 0,
    title: 'Todo',
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100
        },
        priority: {
            type: 'integer'
        }
    },
    required: ['id', 'priority']
};
```

#### Good Example

```ts
const todoSchema = {
    version: 0,
    title: 'Todo List Item',
    description: 'A single task on the todo list of the user.' +
        ' Contains the priority used for sorting.',
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100,
            description: 'The unique id of the todo, like todo1.'
        },
        priority: {
            type: 'integer',
            minimum: 0,
            maximum: 10,
            multipleOf: 1,
            description: 'Importance from 0 (lowest) to 10 (highest).'
        }
    },
    required: ['id', 'priority']
};
```


</Tabs>


### Security and Prompt Injection

Architecturally, WebMCP turns the browser into a "capability surface" with explicit contracts. Security boundaries are clearer because only declared tools are visible and inputs are strictly validated against schemas.

However, be aware that WebMCP **does not completely eliminate prompt injection risks**. It significantly narrows the surface compared to DOM-level automation, but an Agent mimicking a well-behaved query against your schema can still produce corrupted behavior if the prompt itself contains malicious instructions. Ensure your application logic (and RxDB [schema validation](./schema-validation.md)) assumes agent-provided payloads are untrusted.


<BetaBlock since="17.0.0">
APIs and behaviors are subject to change as the official <a href="https://webmachinelearning.github.io/webmcp/">W3C WebMCP specification</a> and browser implementations evolve.
</BetaBlock>


## FAQ

<Faq>
<FaqItem question="What is WebMCP?">

    <div>
        WebMCP (Web Model Context Protocol) is an experimental browser API that allows your web application to seamlessly expose "tools" for AI Agents. It acts as a standardized translation layer between your application's functionality and LLMs running within the browser, enabling natural language interactions with your web application's data. Wait for formal browser support for use in production environments.
    </div>

</FaqItem>
<FaqItem question="How to mix the RxDB WebMCP with own WebMCP tools?">

    <div>
        You can easily mix the RxDB WebMCP tools with your own tools. Since <code>myDatabase.registerWebMCP()</code> internally just calls <code>document.modelContext.registerTool()</code>, you can simply call this native method yourself to register any additional tools that interact with your frontend logic, external APIs, or other non-database components.
    </div>

</FaqItem>
<FaqItem question="How to use the WebMCP polyfill for browsers without native support?">

    <div>
        Since most browsers do not yet natively implement the <code>document.modelContext</code> API, you can use the <a href="https://www.npmjs.com/package/@w3c/webmcp-polyfill" target="_blank">@w3c/webmcp-polyfill</a> package to add support in any browser today. The older <code>@mcp-b/webmcp-polyfill</code> package is deprecated in favor of it.

        Install the package:

        ```bash
        npm install @w3c/webmcp-polyfill
        ```

        Then import it once at the entry point of your application, before any WebMCP tools are registered:

        ```ts
        import '@w3c/webmcp-polyfill/auto';

        // document.modelContext is now available
        import { addRxPlugin } from 'rxdb';
        import { RxDBWebMCPPlugin } from 'rxdb/plugins/webmcp';
        addRxPlugin(RxDBWebMCPPlugin);
        ```

        The polyfill sets up the <code>document.modelContext</code> interface in secure contexts (HTTPS or localhost), so that you can register, list, and execute your tools without native browser support. It does not replace a native <code>document.modelContext</code>.
    </div>

</FaqItem>
<FaqItem question="How can I try WebMCP in Chrome?">

<div>

WebMCP is currently in an early preview phase. You can test it today in Chrome Canary (version 145+) by following these steps:

1. **Enable the flag**: Go to `chrome://flags`, search for "WebMCP for testing", enable it, and relaunch Chrome.
2. **Install the inspector extension**: Install the [Model Context Tool Inspector Extension](https://chromewebstore.google.com/detail/model-context-tool-inspec/gbpdfapgefenggkahomfgkhfehlcenpd) to view registered tools, execute them manually, and test with an agent using Gemini API integration.
3. **Use a live demo**: You can test the integration directly on demo pages like the [RxDB WebMCP Quickstart](https://pubkey.github.io/rxdb-quickstart/).

</div>

</FaqItem>
</Faq>



## Follow up

To learn more about WebMCP and see it in action, check out these resources:
- [WebMCP Chrome Developer Blog Post](https://developer.chrome.com/blog/webmcp-epp?hl=en)
- [RxDB WebMCP Quickstart Repository](https://github.com/pubkey/rxdb-quickstart)
- [Live WebMCP RxDB Demo](https://pubkey.github.io/rxdb-quickstart/)
- Read: [Why Local-First Software Is the Future and what are its Limitations](./articles/local-first-future.md)


