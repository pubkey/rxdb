/**
 * Preload script of the window that runs the unit tests.
 * Runs before the page is loaded and has access to the electron APIs.
 */
const { ipcRenderer } = require('electron');

// used by the electron-ipc storage in test/unit/config.ts
window.ipcRenderer = ipcRenderer;

/**
 * The test-utils read the env variables from the karma config
 * when they do not run in node.js, so the variables are set at the same place.
 */
window.__karma__ = {
    config: {
        env: Object.assign({}, process.env)
    }
};

window.rxdbUnitTestDone = (failures) => ipcRenderer.send('rxdb-unit-test-done', failures);
