/**
 * Ports and start functions of the google-drive-mock
 * and microsoft-onedrive-mock servers.
 *
 * In browsers the tests cannot start a server themselves,
 * so the karma configs of the replication-google-drive and
 * replication-microsoft-onedrive tests start them on these fixed ports.
 *
 * The browser tests import this file too, so the mock servers
 * are imported dynamically with string concatenation which keeps
 * webpack from bundling these Node.js modules.
 */
export const GOOGLE_DRIVE_MOCK_BROWSER_PORT = 18009;
export const MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT = 18010;

export type StartedMockServer = {
    port: number;
    server: any;
};

async function startMockServer(packageName: string, port?: number): Promise<StartedMockServer> {
    if (!port) {
        const getPort = (await import('' + 'get-port' + '')).default;
        port = await getPort() as number;
    }
    const { startServer } = await import('' + packageName + '');
    const server = startServer(port);
    if (server.listening === false) {
        await new Promise(res => server.once('listening', res));
    }
    return { port, server };
}

/**
 * Starts a google-drive-mock server, on a free port if none is given.
 * Only works in Node.js.
 */
export function startGoogleDriveMockServer(port?: number): Promise<StartedMockServer> {
    return startMockServer('google-drive-mock', port);
}

/**
 * Starts a microsoft-onedrive-mock server, on a free port if none is given.
 * Only works in Node.js.
 */
export function startMicrosoftOneDriveMockServer(port?: number): Promise<StartedMockServer> {
    return startMockServer('microsoft-onedrive-mock', port);
}
