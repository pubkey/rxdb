import useIsBrowser from '@docusaurus/useIsBrowser';
import Head from '@docusaurus/Head';
import React, { useEffect } from 'react';
import { triggerTrackingEvent } from '../components/trigger-event';
import { PRICE_PRO_MONTHLY } from '../constants';

/**
 * Thank-you page of the Pipedrive form "rxdb.info - Talk to the maintainer".
 * The form redirects here after the submit. It is opened inside the
 * iframe of the form modal, so it has no navbar and footer.
 */
export default function TalkToMaintainerSubmitted() {
    const isBrowser = useIsBrowser();
    useEffect(() => {
        if (!isBrowser) {
            return;
        }
        /**
         * Same lead value as a pro license request, with an
         * assumed lead-to-sale-rate of 33%.
         */
        triggerTrackingEvent(
            'talk_to_maintainer_lead',
            Math.floor(PRICE_PRO_MONTHLY * 12 / 3),
            1,
            'Lead'
        );
    }, [isBrowser]);

    return (
        <main className="rxui-talk-to-maintainer-submitted">
            <Head>
                <title>Request Submitted - RxDB</title>
                <meta name="robots" content="noindex, nofollow" />
            </Head>
            <br />
            <br />
            <div className="redirectBox" style={{ textAlign: 'center' }}>
                <a href="/" target="_blank">
                    <div className="logo">
                        <img src="/files/logo/logo_text.svg" alt="RxDB" width={120} />
                    </div>
                </a>
                <br />
                <h1>Request Submitted</h1>
                <p style={{ padding: '20px 50px' }}>
                    Thank you. I read every request and answer within two working days.
                    <br />
                    <b>Please check your spam folder</b> if no answer arrives.
                </p>
            </div>
        </main>
    );
}
