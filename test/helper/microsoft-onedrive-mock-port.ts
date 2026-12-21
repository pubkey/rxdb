/**
 * Port of the microsoft-onedrive-mock server that the browser tests use.
 * In browsers the tests cannot start a server themselves,
 * so config/karma.replication-microsoft-onedrive.conf.cjs starts it on this fixed port.
 */
export const MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT = 18010;
