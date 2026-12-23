/**
 * Port of the google-drive-mock server that the browser tests use.
 * In browsers the tests cannot start a server themselves,
 * so config/karma.replication-google-drive.conf.cjs starts it on this fixed port.
 */
export const GOOGLE_DRIVE_MOCK_BROWSER_PORT = 18009;
