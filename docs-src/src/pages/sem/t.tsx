import { useEffect, useState } from 'react';
import Home from '..';
import { getSemVariation } from '../../components/a-b-tests';
import { CONVERSION_WORKER_URL } from '../../components/trigger-event';
import { SemPage } from '../../components/sem/sem-page-renderer';
import { SemPageData } from '../../components/sem/sem-page-types';
import { validateSemPageData } from '../../components/sem/sem-page-validate';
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
 * Without a worker, /sem/t/?template=<key> renders a template directly,
 * which is useful to preview the data format.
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
        const show = (remote: SemRemotePage, slug?: string) => {
            const data = resolveSemRemotePage(remote, slug);
            const errors = data ? validateSemPageData(data) : ['could not resolve page'];
            if (!data || errors.length > 0) {
                console.log('sem page fallback, invalid data:', errors);
                setState({ status: 'fallback' });
                return;
            }
            const letters = Object.keys(data.variations ?? {}).sort();
            setState({ status: 'ready', data, letter: letters.length > 0 ? getSemVariation(letters) : undefined });
        };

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
