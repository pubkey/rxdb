# Angular RxDB Integration with Signals and Observables

> Learn how to use RxDB in Angular. Create the database in a service, render queries as Angular Signals, and use observables with the async pipe.

import {Steps} from '@site/src/components/steps';
import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';
import {Faq, FaqItem} from '@site/src/components/faq';

# Using RxDB with Angular

RxDB works in **Angular** out of the box because both are built on [RxJS](https://rxjs.dev/). Each [RxQuery](https://rxdb.info/rx-query.html.md) and each [RxDocument](https://rxdb.info/rx-document.html.md) exposes an observable that you can render with the `async` pipe. With the `reactivity-angular` plugin, the same values are also available as [Angular Signals](https://angular.dev/guide/signals).

This page shows how to create the [RxDatabase](https://rxdb.info/rx-database.html.md) in an Angular service and how to read and write data in components. The same code runs in the browser, in [Ionic](https://rxdb.info/articles/ionic-database.html.md), and in [Capacitor](https://rxdb.info/capacitor-database.html.md) apps. Only the [storage](https://rxdb.info/rx-storage.html.md) differs between these platforms.

## General Concept

The database is created once, before the app renders, and is then handed to the components through a service. Components never create or configure the database. They only consume it.

There are two ways to bind RxDB data to a template:

- **Signals**: The `reactivity-angular` plugin converts each observable into a `Signal`. Reactive values are accessed with a double dollar sign like `query.$$` or `document.name$$`.
- **Observables**: Each reactive value has a single dollar sign variant like `query.$` which returns an RxJS `Observable` for the `async` pipe.

Both ways can be used at the same time in the same component.

## Usage

### Installation

Install RxDB and RxJS into your Angular project:

```bash
npm install rxdb rxjs
```

### Create the Database Service

Create the database in an init function and expose it through an injectable service. The reactivity factory needs the Angular `Injector`, so `inject(Injector)` has to be called before the first `await` while the injection context is still active.

```ts
// database.service.ts
import { Injectable, Injector, inject } from '@angular/core';
import { createRxDatabase } from 'rxdb';
import type { RxCollection, RxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { createReactivityFactory } from 'rxdb/plugins/reactivity-angular';
import type {
    AngularSignalReactivityLambda
} from 'rxdb/plugins/reactivity-angular';

export type TodoDocType = {
    id: string;
    name: string;
    done: boolean;
    dueAt: string;
    priority: number;
};

const todoSchema = {
    title: 'todo schema',
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        done: { type: 'boolean', default: false },
        dueAt: { type: 'string', format: 'date-time', maxLength: 30 },
        priority: { type: 'integer', minimum: 0, maximum: 10, multipleOf: 1 }
    },
    required: ['id', 'name', 'done', 'dueAt', 'priority'],
    indexes: ['dueAt']
} as const;

// The Reactivity type parameter makes $$ return a typed Signal.
export type MyCollections = {
    todos: RxCollection<
        TodoDocType, {}, {}, {}, AngularSignalReactivityLambda
    >;
};
export type MyDatabase = RxDatabase<
    MyCollections, any, any, AngularSignalReactivityLambda
>;

let myDatabase: MyDatabase;

export async function initDatabase() {
    // must run before the first await
    const injector = inject(Injector);

    myDatabase = await createRxDatabase<
        MyCollections, any, any, AngularSignalReactivityLambda
    >({
        name: 'mydatabase',
        storage: getRxStorageLocalstorage(),
        reactivity: createReactivityFactory(injector)
    });
    await myDatabase.addCollections({
        todos: {
            schema: todoSchema
        }
    });

    /**
     * Start the replication
     * or add middleware hooks here.
     */
}

@Injectable({ providedIn: 'root' })
export class DatabaseService {
    get db(): MyDatabase {
        return myDatabase;
    }
}
```

### Initialize the Database on App Start

Run `initDatabase()` in an app initializer. Angular waits for the returned promise before it renders the first component, so each component can use the database without a loading check.

```ts
// app.config.ts
import { ApplicationConfig, provideAppInitializer } from '@angular/core';
import { initDatabase } from './database.service';

export const appConfig: ApplicationConfig = {
    providers: [
        provideAppInitializer(() => initDatabase())
    ]
};
```

### Render a Query with Signals

Access the `$$` property of a query to get a `Signal` with the query results. The signal updates each time a matching document is inserted, updated, or deleted. The value is `undefined` until the query has emitted its first result.

```ts
// todo-list.component.ts
import { Component, inject } from '@angular/core';
import { DatabaseService } from './database.service';

@Component({
    selector: 'todo-list',
    template: `
        @if (todos(); as list) {
            <ul>
                @for (todo of list; track todo.id) {
                    <li>{{ todo.name }}</li>
                }
            </ul>
            <span>Open todos: {{ openCount() }}</span>
        } @else {
            <span>Loading...</span>
        }
    `
})
export class TodoListComponent {
    private dbService = inject(DatabaseService);

    // Signal<RxDocument[]>
    readonly todos = this.dbService.db.todos.find({
        selector: {},
        sort: [{ dueAt: 'asc' }]
    }).$$;

    // Signal<number>
    readonly openCount = this.dbService.db.todos.count({
        selector: { done: false }
    }).$$;
}
```

The signals are bound to the injector that was passed to `createReactivityFactory()`. This is why they also work with `ChangeDetectionStrategy.OnPush` and in zoneless applications.

### Render a Query with Observables

Instead of signals you can use the observable of the query together with the `async` pipe. The pipe subscribes when the component is created and unsubscribes when it is destroyed.

```ts
// todo-list-observable.component.ts
import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { DatabaseService } from './database.service';

@Component({
    selector: 'todo-list-observable',
    imports: [AsyncPipe],
    template: `
        <ul>
            @for (todo of todos$ | async; track todo.id) {
                <li>{{ todo.name }}</li>
            }
        </ul>
    `
})
export class TodoListObservableComponent {
    private dbService = inject(DatabaseService);

    // Observable<RxDocument[]>
    readonly todos$ = this.dbService.db.todos.find({
        selector: {},
        sort: [{ dueAt: 'asc' }]
    }).$;
}
```

### Write Data

Writes are done with the normal [RxCollection](https://rxdb.info/rx-collection.html.md) and RxDocument methods. Each query that is affected by the write emits a new result, so the templates update without any additional code.

```ts
// insert a document
const todo = await this.dbService.db.todos.insert({
    id: 'todo1',
    name: 'Learn RxDB',
    done: false,
    dueAt: '2026-01-01T10:00:00.000Z',
    priority: 8
});

// update a document
const updatedTodo = await todo.incrementalPatch({ done: true });

// delete a document
await updatedTodo.remove();
```

## Signals for Single Documents and Fields

Signals are not limited to queries. An RxDocument exposes a signal for the whole document, for each field, and for its deleted state. This is useful for detail views and edit forms.

```ts
const todo = await this.dbService.db.todos.findOne('todo1').exec(true);

// Signal with the latest state of the document
const todoSignal = todo.$$;

// Signal<string> with the value of a single field
const nameSignal = todo.name$$;

// Signal<boolean> that is true after the document was deleted
const deletedSignal = todo.deleted$$;
```

A `findOne()` query also has a `$$` property. Its signal contains the document or `null` when no document matches. All available reactive getters are listed in the [custom reactivity documentation](https://rxdb.info/reactivity.html.md#accessing-custom-reactivity-objects).

## Replication Status

An [RxReplicationState](https://rxdb.info/replication.html.md) exposes observables like `active$` and `error$`. Convert them with `toSignal()` from `@angular/core/rxjs-interop` to show a sync indicator.

```ts
import { Component, input, computed } from '@angular/core';
import { toSignal, toObservable } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs';
import type { RxReplicationState } from 'rxdb/plugins/replication';

@Component({
    selector: 'sync-indicator',
    template: `<span>{{ label() }}</span>`
})
export class SyncIndicatorComponent {
    readonly replicationState = input.required<RxReplicationState<any, any>>();

    private readonly active = toSignal(
        toObservable(this.replicationState).pipe(
            switchMap(state => state.active$)
        ),
        { initialValue: false }
    );

    readonly label = computed(() => this.active() ? 'Syncing...' : 'Idle');
}
```

## Server-Side Rendering

RxDB also runs during Angular server-side rendering. On the server there is no IndexedDB or localStorage, so you have to use the [memory storage](https://rxdb.info/rx-storage-memory.html.md) there and skip the replication. The [RxDB Angular example](https://github.com/pubkey/rxdb/tree/master/examples/angular) switches the storage through the Angular environment files.

## FAQ

Yes. The `reactivity-angular` plugin of **[RxDB](https://rxdb.info/rx-database.html.md)** converts each observable value into an Angular `Signal`. You get the signal with the double dollar sign, for example `collection.find().$$` or `document.name$$`. The plugin uses `toSignal()` from `@angular/core/rxjs-interop` under the hood.

No. Signals from the **[reactivity plugin](https://rxdb.info/reactivity.html.md)** notify Angular directly and the `async` pipe marks the component for check on each emit. Both work in zoneless applications and with `ChangeDetectionStrategy.OnPush`.

Create it once in an app initializer with `provideAppInitializer()` and expose it through an injectable service. Do not create the **[RxDatabase](https://rxdb.info/rx-database.html.md)** inside of a component, because components are created and destroyed many times while the database must exist only once.

For a quick start in the browser use the **[localStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md)**. For bigger datasets use the [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md) or the [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html.md). In Ionic and Capacitor apps the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) is the recommended choice.

## Follow Up

- The [RxDB Angular example](https://github.com/pubkey/rxdb/tree/master/examples/angular) contains a full application with signals, observables, replication, and server-side rendering.
- Read how [signals and custom reactivity](https://rxdb.info/reactivity.html.md) work in RxDB.
- Learn why RxDB fits Angular apps in the [Angular database article](https://rxdb.info/articles/angular-database.html.md) and how it compares to plain IndexedDB in [IndexedDB in Angular](https://rxdb.info/articles/angular-indexeddb.html.md).
- RxDB also has integrations for [React](https://rxdb.info/react.html.md), [Vue](https://rxdb.info/vue.html.md), and [Svelte](https://rxdb.info/svelte.html.md).
- Start with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).
