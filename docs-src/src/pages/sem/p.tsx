import { useEffect, useState } from 'react';
import Home from '..';
import { getSemVariation } from '../../components/a-b-tests';
import { CONVERSION_WORKER_URL } from '../../components/trigger-event';

/**
 * Data-driven SEM landingpage: /sem/p/?id=<slug>
 *
 * Unlike the hand-written SEM pages in this folder, the copy (meta title,
 * meta description and the a/b test variations with title, text and
 * bulletpoints) is not in this file. It is loaded at runtime from
 * GET <CONVERSION_WORKER_URL>/api/sem/<slug>, so new landing pages and new
 * variations go live without a deploy of this site.
 *
 * The worker validates every page before it stores it (plain text only, no
 * links or markup, fixed length limits, exactly 4 bulletpoints) and enforces
 * the same letter rules as the hand-written pages: a published letter's copy
 * never changes, retired letters never come back, letters are never reused.
 * So the a/b assignment (getSemVariation) and the tracking events
 * utm_<campaign>_v<letter>_<event> work exactly like on the other SEM pages.
 *
 * Fallback: when the id is missing or invalid, the worker answers 404 (unknown
 * page or switched off) or does not answer within FETCH_TIMEOUT_MS, the page
 * shows the default homepage hero instead of an empty one.
 */

type SemVariation = {
    title: string;
    text: string;
    bulletpoints: string[];
};
type SemData = {
    slug: string;
    version: number;
    metaTitle: string;
    metaDescription: string;
    variations: { [letter: string]: SemVariation; };
};

const FETCH_TIMEOUT_MS = 3000;
const SLUG_RE = /^ai[a-z0-9]{2,14}$/;

/**
 * Titles may mark words as bold with **double asterisks**. Everything is
 * rendered as plain text nodes, never as HTML.
 */
function renderTitle(title: string) {
    return <>{
        title.split('**').map((part, i) => i % 2 === 1 ? <b key={i}>{part}</b> : <span key={i}>{part}</span>)
    }</>;
}

function hidden(text: string) {
    return <span style={{ visibility: 'hidden' }}>{text}</span>;
}

type State =
    | { status: 'loading'; }
    | { status: 'fallback'; }
    | { status: 'ready'; data: SemData; letter: string; };

export default function Page() {
    const [state, setState] = useState<State>({ status: 'loading' });

    useEffect(() => {
        const id = new URLSearchParams(location.search).get('id') || '';
        if (!SLUG_RE.test(id)) {
            setState({ status: 'fallback' });
            return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        fetch(CONVERSION_WORKER_URL + '/api/sem/' + id, { signal: controller.signal })
            .then(res => res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)))
            .then((data: SemData) => {
                const letters = Object.keys(data.variations || {}).sort();
                if (letters.length === 0) {
                    throw new Error('no variations');
                }
                setState({ status: 'ready', data, letter: getSemVariation(letters) });
            })
            .catch(err => {
                console.log('sem page ' + id + ' fallback: ' + err);
                setState({ status: 'fallback' });
            })
            .finally(() => clearTimeout(timer));
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, []);

    if (state.status === 'fallback') {
        return Home({});
    }
    if (state.status === 'loading') {
        // keep the hero's layout while the copy loads, so nothing jumps
        return Home({
            sem: {
                id: 'gads',
                metaTitle: 'RxDB: The Local-First Database for JavaScript',
                metaDescription: 'RxDB is a local-first NoSQL database for JavaScript with reactive queries and sync to your own backend.',
                title: hidden('Loading the local-first database'),
                text: hidden('RxDB is a local-first NoSQL database for JavaScript that runs inside your app and syncs with your backend.'),
                bulletpoints: [hidden('Loading'), hidden('Loading'), hidden('Loading'), hidden('Loading')]
            }
        });
    }
    const variation = state.data.variations[state.letter];
    return Home({
        sem: {
            id: 'gads',
            metaTitle: state.data.metaTitle,
            metaDescription: state.data.metaDescription,
            title: renderTitle(variation.title),
            text: <>{variation.text}</>,
            bulletpoints: variation.bulletpoints.map((b, i) => <span key={i}>{b}</span>)
        }
    });
}
