---
title: Monitor RxDB with Sentry - Replication Errors and Timings
slug: sentry.html
description: Learn how to monitor RxDB with Sentry. Report replication errors from all clients, keep document data out of the events, and measure storage operations.
image: /headers/sentry.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';

# Monitor RxDB with Sentry

In a [local-first app](./local-first-future.md) the database runs on the device of your user. When the [replication](../replication.md) fails there, your server logs might not show it. With **Sentry** you can collect these errors from all clients. This page explains how to report the replication errors of [RxDB](https://rxdb.info/), how to keep document data out of the events, and how to measure the storage operations.

The smallest version sends only the error code:

```ts
import * as Sentry from '@sentry/browser';

replicationState.error$.subscribe(error => {
    Sentry.captureMessage('RxDB error ' + error.code);
});
```

The `error$` observable is part of the [RxReplicationState](../rx-replication-state.md), so this works with all replication plugins. The meaning of each code is listed on the [error page](../errors.md).

<RxdbLogo alt="Monitor RxDB with Sentry" />

## Report Replication Errors

The minimal version has no stack trace, and it sends too many events. When a pull or push handler throws, RxDB emits the error and runs the handler again after the `retryTime` (default: 5 seconds). This means one broken endpoint can emit the same error up to 720 times per hour on each client. You have to throttle the reports.

There is a second problem. An `RxError` contains its parameters in the error message, and for a failed push these parameters contain the documents. If you pass the error directly to `Sentry.captureException()`, you also send the data of your users. So the message has to be replaced before the event is sent.

The following file solves both problems:

```ts
// sentry-rxdb.ts
import * as Sentry from '@sentry/browser';
import type { ErrorEvent } from '@sentry/browser';
import type { RxReplicationState } from 'rxdb/plugins/replication';

const RXDB_ERROR_TYPE = /^Rx(?:Type)?Error \((.+)\)$/;

/**
 * Removes the document data from all RxDB errors
 * and adds the error code to the grouping.
 */
export function scrubRxDBErrors(event: ErrorEvent): ErrorEvent {
    for (const exception of event.exception?.values ?? []) {
        const code = exception.type?.match(RXDB_ERROR_TYPE)?.[1];
        if (code) {
            exception.value = 'RxDB error ' + code
                + ', see https://rxdb.info/errors.html#' + code;
            event.tags = { ...event.tags, 'rxdb.code': code };
            event.fingerprint = ['{{ default }}', 'rxdb', code];
        }
    }
    return event;
}

/**
 * Reports the errors of a replication,
 * at most once per error code in each time window.
 */
export function reportReplicationErrors(
    replicationState: RxReplicationState<any, any>,
    throttleTime = 10 * 60 * 1000
) {
    const lastReport = new Map<string, number>();
    return replicationState.error$.subscribe((error: any) => {
        // Being offline is a normal state, not an error.
        if (navigator.onLine === false) {
            return;
        }
        const key = error.code ?? error.name;
        const now = Date.now();
        if (now - (lastReport.get(key) ?? -Infinity) < throttleTime) {
            return;
        }
        lastReport.set(key, now);
        Sentry.captureException(error, {
            tags: {
                'rxdb.collection': replicationState.collection.name,
                'rxdb.replication': replicationState.replicationIdentifier
            }
        });
    });
}
```

Set `scrubRxDBErrors` as the [beforeSend](https://docs.sentry.io/platforms/javascript/configuration/filtering/) hook, so that it also runs for uncaught RxDB errors which Sentry collects by itself:

```ts
import * as Sentry from '@sentry/browser';
import { replicateRxCollection } from 'rxdb/plugins/replication';
import {
    scrubRxDBErrors,
    reportReplicationErrors
} from './sentry-rxdb';

Sentry.init({
    dsn: 'https://examplePublicKey@o0.ingest.sentry.io/0',
    integrations: [Sentry.browserTracingIntegration()],
    // only trace 10% of the page loads and navigations
    tracesSampleRate: 0.1,
    beforeSend: scrubRxDBErrors
});

const replicationState = replicateRxCollection({
    collection: myDatabase.todos,
    replicationIdentifier: 'todos-http',
    pull: { /* ... */ },
    push: { /* ... */ }
});
reportReplicationErrors(replicationState);
```

In Sentry you can now filter by the tags `rxdb.code`, `rxdb.collection`, and `rxdb.replication`.

Keep in mind that:

- **The original message is removed**: The error that your handler has thrown can contain a server response, so its message is not sent. If you need more details, add a tag with a value that you know is safe, like the HTTP status code.
- **Only RxDB errors are scrubbed**: An error from your own code or from the `pull.stream$` is sent as it is.
- **Console logs are recorded**: Sentry stores `console` calls as [breadcrumbs](https://docs.sentry.io/platforms/javascript/enriching-events/breadcrumbs/). When you log an RxDB error with `console.error()`, its full message can be attached to the next event. Log only `error.code` in production.

## Measure Storage Operations

The [logger plugin](../logger.md) <PremiumIcon /> calls a hook at the start and at the end of each operation on the [RxStorage](../rx-storage.md). With these hooks you can create one Sentry [span](https://docs.sentry.io/platforms/javascript/tracing/instrumentation/) per operation:

```ts
// sentry-rxdb-spans.ts
import * as Sentry from '@sentry/browser';

const openSpans = new Map<unknown, ReturnType<typeof Sentry.startInactiveSpan>>();

function endSpan(logId: unknown, failed: boolean) {
    const span = openSpans.get(logId);
    if (!span) {
        return;
    }
    openSpans.delete(logId);
    if (failed) {
        // 2 = error
        span.setStatus({ code: 2 });
    }
    span.end();
}

export const sentryLoggerHooks = {
    // The third parameter 'args' can contain documents, so it is not used.
    onOperationStart: (operationsName: string, logId: unknown) => {
        openSpans.set(logId, Sentry.startInactiveSpan({
            name: 'rxdb.' + operationsName,
            op: 'db',
            // do not create a new transaction for each storage operation
            onlyIfParent: true,
            attributes: { 'db.system.name': 'rxdb' }
        }));
    },
    onOperationEnd: (_name: string, logId: unknown) => endSpan(logId, false),
    onOperationError: (_name: string, logId: unknown) => endSpan(logId, true)
};
```

Then wrap your storage with the logger when you create the [RxDatabase](../rx-database.md):

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { wrappedLoggerStorage } from 'rxdb-premium/plugins/logger';
import {
    getRxStorageIndexedDB
} from 'rxdb-premium/plugins/storage-indexeddb';
import { sentryLoggerHooks } from './sentry-rxdb-spans';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: wrappedLoggerStorage({
        storage: getRxStorageIndexedDB({}),
        settings: {
            // do not log the internal replication metadata
            metaStorageInstances: false
        },
        ...sentryLoggerHooks
    })
});
```

The spans show up inside of the page load or navigation trace. There you can see how much of the loading time is spent in the storage. When it is too much, compare the [performance of the RxStorages](../rx-storage-performance.md).

## Limitations

- **Only during page loads and navigations**: Because of `onlyIfParent`, operations that run later are not measured. To measure one of them, run it inside of `Sentry.startSpan()`.
- **No Queries dashboard**: The [Queries dashboard](https://docs.sentry.io/product/dashboards/sentry-dashboards/backend/queries/) of Sentry is only available for backend projects. RxDB spans from the browser are visible in the traces instead.

## FAQ

<Faq>
<FaqItem question="Does RxDB have a Sentry plugin?">

No. You do not need one, because the replication errors are available on the `error$` observable of the [RxReplicationState](../rx-replication-state.md) and the storage operations on the hooks of the [logger plugin](../logger.md).

</FaqItem>
<FaqItem question="Do I need RxDB Premium to use RxDB with Sentry?">

No. Reporting errors works with the open source version of RxDB. Only the storage timings need the [logger plugin](../logger.md), which is part of [RxDB Premium](/premium/).

</FaqItem>
<FaqItem question="Does Sentry receive the documents of my users?">

Yes, when you pass an `RxError` to Sentry without a `beforeSend` hook, because the error message contains the error parameters. With the `scrubRxDBErrors()` function from this page, the message is replaced by the [error code](../errors.md).

</FaqItem>
<FaqItem question="Why does Sentry show only an RxDB error code instead of the full message?">

The full error messages are not included in the production build of RxDB to keep the build size small. Look up the code on the [error page](../errors.md), or reproduce the problem with the [dev-mode plugin](../dev-mode.md) during development.

</FaqItem>
</Faq>

## Follow Up

- Start with the [RxDB Quickstart](../quickstart.md).
- Read how the [replication handles errors](../rx-replication-state.md#error-handling).
- Inspect the replication on your own device with the [database viewer](../db-viewer.md).
- Ask questions in the [RxDB chat](/chat/).
