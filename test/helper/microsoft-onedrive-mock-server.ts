import { startServer } from 'microsoft-onedrive-mock';
export { MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT } from './microsoft-onedrive-mock-port.ts';

export function startMicrosoftOneDriveMockServer(port: number) {
    return startServer(port);
}
