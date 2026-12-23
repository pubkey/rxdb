import { startServer } from 'google-drive-mock';
export { GOOGLE_DRIVE_MOCK_BROWSER_PORT } from './google-drive-mock-port.ts';

export function startGoogleDriveMockServer(port: number) {
    return startServer(port);
}
