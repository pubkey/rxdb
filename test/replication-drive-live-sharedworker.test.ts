import assert from 'assert';
import {
    SignalingState as DriveSignalingState
} from '../src/plugins/replication-google-drive/index.ts';
import {
    SignalingState as OneDriveSignalingState
} from '../src/plugins/replication-microsoft-onedrive/index.ts';

/**
 * Documented live replication (live:true is the default) must also
 * work where there is no `process.nextTick` and no
 * `RTCPeerConnection` - for example in a SharedWorker, which has
 * neither `window` nor `document`. Today SignalingState throws
 * RC7 from ensureProcessNextTickIsSet() before any signaling
 * starts, and peer creation assumes a WebRTC implementation.
 *
 * Expected behaviour: constructing the signaling state does not
 * throw, WebRTC peers are skipped (webRtcEnabled === false) while
 * the signaling-file polling loop keeps running and still emits
 * resync, listeners are only attached where the global exists,
 * and close() aborts the backoff wait instead of leaving the loop
 * asleep until the next poll.
 */

const realFetch = globalThis.fetch;
const realNextTick = (process as any).nextTick;
const realRTCPeerConnection = (globalThis as any).RTCPeerConnection;

function jsonResponse(body: any, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
    });
}

function stubFetch() {
    globalThis.fetch = ((url: any, init?: any) => {
        const u = String(url);
        if (init?.method === 'POST' || init?.method === 'PUT') {
            return jsonResponse({ id: 'x' });
        }
        if (u.includes('children')) {
            return jsonResponse({ value: [], files: [] });
        }
        return jsonResponse({ files: [], value: [] });
    }) as any;
}

const driveOptions: any = {
    oauthClientId: 'x',
    authToken: 'tok',
    apiEndpoint: 'https://drive.test',
    folderPath: 'app/vault',
    space: 'drive',
    transactionTimeout: 60000
};
const driveInit: any = { signalingFolderId: 'sig-1' };

const oneDriveOptions: any = {
    authToken: 'tok',
    apiEndpoint: 'https://graph.test/v1.0',
    driveId: 'me/drive',
    folderPath: 'app/vault',
    transactionTimeout: 60000
};

function hideNextTick() {
    (process as any).nextTick = undefined;
}
function restoreNextTick() {
    (process as any).nextTick = realNextTick;
}

describe('replication-drive-live-sharedworker.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
        restoreNextTick();
        (globalThis as any).RTCPeerConnection = realRTCPeerConnection;
    });

    it('google-drive SignalingState does not throw without process.nextTick, skips WebRTC peers, still polls', async () => {
        stubFetch();
        hideNextTick();
        let state: any;
        try {
            state = new DriveSignalingState(driveOptions, driveInit, {});
        } finally {
            restoreNextTick();
        }
        assert.strictEqual(state.webRtcEnabled, false);
        // Polling loop is alive: an explicit poll resolves without peers.
        await state.processNewMessages();
        state.close();
        assert.strictEqual(state.closed, true);
    });

    it('microsoft-onedrive SignalingState does not throw without process.nextTick, skips WebRTC peers, still polls', async () => {
        stubFetch();
        hideNextTick();
        let state: any;
        try {
            state = new OneDriveSignalingState(oneDriveOptions, driveInit, {});
        } finally {
            restoreNextTick();
        }
        assert.strictEqual(state.webRtcEnabled, false);
        await state.processNewMessages();
        state.close();
        assert.strictEqual(state.closed, true);
    });

    it('google-drive SignalingState enables WebRTC when nextTick and RTCPeerConnection are present', () => {
        stubFetch();
        (globalThis as any).RTCPeerConnection = class FakeRTCPeerConnection { };
        const state: any = new DriveSignalingState(driveOptions, driveInit, {});
        assert.strictEqual(state.webRtcEnabled, true);
        state.close();
    });

    it('google-drive SignalingState stays disabled without nextTick even when wrtc is passed', () => {
        stubFetch();
        hideNextTick();
        let state: any;
        try {
            state = new DriveSignalingState(driveOptions, driveInit, {
                wrtc: { RTCPeerConnection: class { } } as any
            });
        } finally {
            restoreNextTick();
        }
        assert.strictEqual(state.webRtcEnabled, false);
        state.close();
    });
});
