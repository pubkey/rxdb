import type {
    RxCollection,
    RxPlugin
} from '../../types/index.d.ts';
import { getCleanupPolicy } from './cleanup-helper.ts';
import {
    handleCleanupRequests,
    stopHandlingCleanupRequests
} from './cleanup-multi-instance.ts';
import { RX_STATE_BY_COLLECTION, cleanupRxState, startCleanupForRxState } from './cleanup-state.ts';
import { cleanupRxCollection, cleanupRxCollectionOnLeader, startCleanupForRxCollection } from './cleanup.ts';
import { addRxPlugin } from '../../plugin.ts';
import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';

export const RxDBCleanupPlugin: RxPlugin = {
    name: 'cleanup',
    rxdb: true,
    /**
     * With cleanupPolicy.waitForLeadership, the automatic cleanup
     * calls RxDatabase.waitForLeadership() which only exists
     * with the leader-election plugin.
     */
    init() {
        addRxPlugin(RxDBLeaderElectionPlugin);
    },
    prototypes: {
        RxCollection: (proto: any) => {
            proto.cleanup = async function (this: RxCollection, minimumDeletedTime?: number): Promise<boolean> {
                const cleanupPolicy = getCleanupPolicy(this.database, minimumDeletedTime);
                return cleanupRxCollectionOnLeader(this, cleanupPolicy);
            };
        }
    },
    hooks: {
        createRxDatabase: {
            after: (i) => {
                handleCleanupRequests(i.database, (collection, cleanupPolicy, isState) => {
                    if (!isState) {
                        return cleanupRxCollection(collection, cleanupPolicy);
                    }
                    const state = RX_STATE_BY_COLLECTION.get(collection);
                    return state ? cleanupRxState(state, cleanupPolicy) : undefined;
                });
            }
        },
        preCloseRxDatabase: {
            after: stopHandlingCleanupRequests
        },
        createRxCollection: {
            after: (i) => {
                startCleanupForRxCollection(i.collection);
            }
        },
        createRxState: {
            after: (i) => {
                startCleanupForRxState(i.state);
            }
        }
    }
};

export * from './cleanup.ts';
export * from './cleanup-helper.ts';
export * from './cleanup-state.ts';
export * from './cleanup-multi-instance.ts';
