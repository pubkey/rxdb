const baseConfig = require('./karma.conf.cjs');

/**
 * Runs test/replication-microsoft-onedrive.test.ts in browsers.
 * Some behavior only exists in browsers, for example that
 * Microsoft Graph does not expose the Date header to them.
 * The microsoft-onedrive-mock server cannot run inside the browser,
 * so it is started here on a fixed port.
 */
module.exports = async function (config) {
    await baseConfig(config);

    const {
        MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT,
        startMicrosoftOneDriveMockServer
    } = await import('../test_tmp/helper/microsoft-onedrive-mock-server.js');
    startMicrosoftOneDriveMockServer(MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT);

    const testFile = '../test_tmp/replication-microsoft-onedrive.test.js';
    config.set({
        files: [testFile],
        preprocessors: {
            [testFile]: ['webpack', 'sourcemap'],
            [config.webpack.output.path + '/**/*.js']: ['sourcemap']
        },
        /**
         * Chromium refuses to start its sandbox when it runs as root,
         * for example inside of a container.
         */
        customLaunchers: {
            ChromeHeadlessNoSandbox: {
                base: 'ChromeHeadless',
                flags: ['--no-sandbox']
            }
        }
    });
};
