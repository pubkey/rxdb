/**
 * Main process of the electron app that runs the unit tests.
 * It exposes the storage to the renderer process via IPC
 * and opens a window that runs the mocha tests.
 */
import electron from 'electron';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootPath = path.join(__dirname, '../../');
const { app, BrowserWindow, ipcMain } = electron;

/**
 * Must be equal to the key in test/unit/config.ts
 */
const IPC_STORAGE_KEY = 'rxdb-unit-test-storage';
const PAGE_SERVER_PORT = 18008;

/**
 * @link https://github.com/electron/electron/issues/19775#issuecomment-834649057
 */
process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true';

/**
 * The page is served via http instead of the file:// protocol,
 * so that the tests have a normal origin like they have in the browser tests.
 */
const BUNDLE_FOLDER = path.join(rootPath, 'test_tmp', 'electron');
const PAGE_FILES = {
    '/': [path.join(__dirname, 'index.html'), 'text/html'],
    '/mocha.js': [require.resolve('mocha/mocha.js'), 'text/javascript']
};
function startPageServer() {
    const server = http.createServer((req, res) => {
        const urlPath = req.url.split('?')[0];
        // everything else is the test bundle and its chunks
        const file = PAGE_FILES[urlPath] || [path.join(BUNDLE_FOLDER, path.basename(urlPath)), 'text/javascript'];
        if (!fs.existsSync(file[0])) {
            res.writeHead(404);
            res.end();
            return;
        }
        res.writeHead(200, {
            'Content-Type': file[1],
            // WebMCP requires an origin-keyed agent cluster.
            'Origin-Agent-Cluster': '?1'
        });
        fs.createReadStream(file[0]).pipe(res);
    });
    return new Promise(res => server.listen(PAGE_SERVER_PORT, () => res()));
}

function exit(code) {
    /**
     * app.exit() does not wait for the stdout to be flushed,
     * so we write an empty string and exit in the callback.
     */
    process.stdout.write('', () => app.exit(code));
}

app.on('window-all-closed', () => exit(1));

/**
 * By default electron shows uncaught errors of the main process in a dialog window
 * which would block the CI run until it times out.
 */
function onError(err) {
    console.error('# error in the electron main process:');
    console.error(err);
    exit(1);
}
process.on('uncaughtException', onError);
process.on('unhandledRejection', onError);

async function run() {
    const { exposeIpcMainRxStorage } = await import('../../plugins/electron/index.mjs');
    const { getRxStorageMemory } = await import('../../plugins/storage-memory/index.mjs');
    const { startTestServers } = await import('../../test_tmp/helper/test-servers.js');

    await app.whenReady();

    exposeIpcMainRxStorage({
        key: IPC_STORAGE_KEY,
        storage: getRxStorageMemory(),
        ipcMain
    });

    // the graphql-, signaling- and file-servers that are required by the tests
    startTestServers();
    await startPageServer();

    const browserWindow = new BrowserWindow({
        width: 1024,
        height: 768,
        webPreferences: {
            /**
             * The page has no access to node.js, same as in a production app.
             * Only the ipcRenderer is passed to it by the preload script.
             */
            nodeIntegration: false,
            contextIsolation: false,
            /**
             * The tests have timeouts, so the timers
             * must not be throttled when the window is not visible.
             */
            backgroundThrottling: false,
            preload: path.join(__dirname, 'preload.cjs')
        }
    });

    // forward the logs of the renderer process to the terminal
    browserWindow.webContents.on('console-message', (event) => {
        console.log(event.message);
    });
    browserWindow.webContents.on('render-process-gone', (_event, details) => {
        console.error('# renderer process is gone: ' + details.reason);
        exit(1);
    });
    browserWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
        console.error('# window failed to load: ' + errorCode + ' ' + errorDescription);
        exit(1);
    });

    ipcMain.on('rxdb-unit-test-done', (_event, failures) => {
        console.log('# electron tests done, failures: ' + failures);
        exit(failures > 0 ? 1 : 0);
    });

    await browserWindow.loadURL('http://localhost:' + PAGE_SERVER_PORT + '/');
}
run().catch(onError);
