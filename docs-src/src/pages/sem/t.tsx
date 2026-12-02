import { useEffect, useState } from 'react';
import Home from '..';
import { getSemVariation } from '../../components/a-b-tests';
import { CONVERSION_WORKER_URL } from '../../components/trigger-event';
import { SemPage } from '../../components/sem/sem-page-renderer';
import { SemPageData } from '../../components/sem/sem-page-types';
import { validateSemChanges, validateSemPageData } from '../../components/sem/sem-page-validate';
import { SEM_PAGE_TEMPLATES } from '../../components/sem/pages';
import { resolveSemRemotePage, SemRemotePage } from '../../components/sem/sem-remote';

/**
 * Data-driven SEM landingpage built from sections: /sem/t/?id=<slug>
 *
 * Loads GET <CONVERSION_WORKER_URL>/api/sem-page/<slug>, which answers with
 * a SemRemotePage. A remote page either starts from one of the templates in
 * src/components/sem/pages/ and changes parts of it, or defines all sections
 * itself. Which sections are shown, their order and their text all come from
 * the data. See src/components/sem/README.md.
 *
 * Without a worker, /sem/t/?template=<key> renders a template directly.
 * On localhost, ?preview=<base64url JSON> renders a page from the URL and
 * &variation=<letter> forces a variation. `npm run sem -- url <file>`
 * prints such a URL.
 *
 * Fallback: invalid id, invalid data, 404 or no answer within
 * FETCH_TIMEOUT_MS show the default homepage.
 */

const FETCH_TIMEOUT_MS = 3000;
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{2,39}$/;

type State =
    | { status: 'loading'; }
    | { status: 'fallback'; }
    | { status: 'ready'; data: SemPageData; letter?: string; };

export default function Page() {
    const [state, setState] = useState<State>({ status: 'loading' });

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        const show = (remote: SemRemotePage, slug?: string) => {
            const data = resolveSemRemotePage(remote, slug);
            const base = remote.template ? SEM_PAGE_TEMPLATES[remote.template] : undefined;
            const errors = data
                ? [
                    ...validateSemChanges({ ...(base ?? {}), ...(remote.page ?? {}) } as SemPageData, remote),
                    ...validateSemPageData(data)
                ]
                : ['could not resolve page'];
            if (!data || errors.length > 0) {
                console.log('sem page fallback, invalid data:', errors);
                setState({ status: 'fallback' });
                return;
            }
            const letters = Object.keys(data.variations ?? {}).sort();
            const forced = isLocal ? params.get('variation') : null;
            const letter = forced && letters.includes(forced)
                ? forced
                : (letters.length > 0 ? getSemVariation(letters) : undefined);
            setState({ status: 'ready', data, letter });
        };

        /**
         * Local preview for agents and authors: the page JSON is passed
         * base64url-encoded in the URL. Only on localhost, so that nobody
         * can make rxdb.info render text from a crafted link.
         */
        const preview = isLocal ? params.get('preview') : null;
        if (preview) {
            try {
                const binary = atob(preview.replace(/-/g, '+').replace(/_/g, '/'));
                const json = new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
                show(JSON.parse(json), 'preview');
            } catch (err) {
                console.log('sem page preview could not be parsed: ' + err);
                setState({ status: 'fallback' });
            }
            return;
        }

        const template = params.get('template');
        if (template) {
            show({ template });
            return;
        }

        const id = params.get('id') || '';
        if (!SLUG_REGEX.test(id)) {
            setState({ status: 'fallback' });
            return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        fetch(CONVERSION_WORKER_URL + '/api/sem-page/' + id, { signal: controller.signal })
            .then(res => res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)))
            .then((remote: SemRemotePage) => show(remote, id))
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
        return <Home />;
    }
    if (state.status === 'loading') {
        return <div style={{ minHeight: '100vh', background: 'var(--bg-color-dark)' }} />;
    }
    return <SemPage data={state.data} variation={state.letter} />;
}
