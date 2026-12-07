import React from 'react';
import { AgentPrompt } from './agent-prompt';

const LLMS_TXT = 'https://rxdb.info/llms.txt';

/**
 * Agent prompt that migrates a project from another database to RxDB.
 * The link to the llms.txt of RxDB is appended to the task.
 *
 * Usage in .md/.mdx files:
 *
 * <MigrationAgentPrompt
 *     from="PouchDB"
 *     task="Migrate this project from PouchDB to RxDB. Then show me the difference in query speed"
 * />
 */
export function MigrationAgentPrompt(props: {
    /**
     * Name of the tool that the project migrates away from.
     */
    from: string;
    /**
     * The migration task for the agent, as one or two sentences.
     */
    task: string;
}) {
    return <div className="rxui-migration-agent-prompt" style={{ marginTop: 20, marginBottom: 20 }}>
        <AgentPrompt
            title={'Migrate from ' + props.from + ' with your agent'}
            prompt={props.task + ': ' + LLMS_TXT}
            trackingId="docs_migration_prompt_copy"
            centered
        />
    </div>;
}
