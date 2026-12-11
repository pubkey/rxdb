# RxDB Tauri example

This is an example usage of RxDB with [Tauri](https://tauri.app/) and the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html). It implements a simple heroes-list which can be filled by the user.

It is built with the [Tauri CLI](https://tauri.app/reference/cli/) and the [SQL plugin](https://v2.tauri.app/plugin/sql/).

# Try it out

1. clone the whole [RxDB-repo](https://github.com/pubkey/rxdb)
2. go into project `cd rxdb`
3. run `npm install && npm run build`
4. go to this folder `cd examples/tauri`
5. run `npm run preinstall && npm install -D`
6. run `npm run tauri dev`

# Tests

To run the tests, you must [install the Tauri Driver and other dependencies](https://v2.tauri.app/develop/tests/webdriver/#system-dependencies).
