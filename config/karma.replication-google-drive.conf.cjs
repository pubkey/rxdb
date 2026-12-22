const baseConfig = require('./karma.conf.cjs');

/**
 * Runs test/replication-google-drive.test.ts in browsers.
 * Some behavior only exists in browsers, for example the HTTP cache
 * that revalidates repeated downloads with If-None-Match.
 * The google-drive-mock server cannot run inside the browser,
 * so it is started here on a fixed port.
 */
module.exports = async function (config) {
    await baseConfig(config);

    const {
        GOOGLE_DRIVE_MOCK_BROWSER_PORT,
        startGoogleDriveMockServer
    } = await import('../test_tmp/helper/cloud-mock-servers.js');
    await startGoogleDriveMockServer(GOOGLE_DRIVE_MOCK_BROWSER_PORT);

    const testFile = '../test_tmp/replication-google-drive.test.js';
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
