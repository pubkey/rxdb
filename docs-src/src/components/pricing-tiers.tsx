import React, { useState } from 'react';
import { NON_PREMIUM_COLLECTION_LIMIT, PRICE_CORPORATE_YEARLY, PRICE_PRO_MONTHLY, PRICE_PRO_PLUS_MONTHLY } from '../constants';
import { triggerTrackingEvent } from './trigger-event';
import { IframeFormModal } from './modal';
import { Button } from './button';
import { IconChevronsRight } from './icons/chevrons-right';

export type PricingTierId = 'free' | 'pro' | 'pro-plus' | 'corporate';
export type PricingTier = {
    id: PricingTierId;
    name: React.ReactNode;
    description: React.ReactNode;
    pricePrefix?: string;
    price: number;
    per: string;
    priceSub: React.ReactNode;
    features: React.ReactNode[];
    notIncluded?: React.ReactNode[];
    cta: React.ReactNode;
    /**
     * Tiers without a href open their request form in a dialog.
     */
    href?: string;
    recommended?: boolean;
};

export const PRICING_TIERS: PricingTier[] = [
    {
        id: 'free',
        name: 'Free',
        description: 'Open-source core. Get started for free.',
        price: 0,
        per: 'forever',
        priceSub: <a href="https://github.com/pubkey/rxdb/blob/master/LICENSE.txt" target="_blank">Apache 2.0 License</a>,
        features: [
            'RxDB core (schemas, queries, hooks)',
            'Replication & realtime sync',
            'Default RxStorage (Dexie, Memory, LokiJS)',
            'Schema validation & migration',
            <>Up to <a href="/rx-collection.html#faq" target="_blank">{NON_PREMIUM_COLLECTION_LIMIT} open collections</a> in parallel.</>,
            'Community support on GitHub & Discord',
        ],
        notIncluded: [
            'Premium storages (OPFS, SQLite, Filesystem)',
            'Performance plugins (Sharding, Memory Mapped)',
        ],
        cta: 'Get started',
        href: '/quickstart.html',
    },
    {
        id: 'pro',
        name: 'Pro',
        description: 'Production-grade storage engines.',
        price: PRICE_PRO_MONTHLY,
        per: 'month',
        priceSub: 'billed annually, unlimited developers',
        features: [
            'Everything in Free',
            <><a href="/rx-storage-opfs.html" target="_blank">RxStorage OPFS</a> - newest browser storage</>,
            <><a href="/rx-storage-indexeddb.html" target="_blank">RxStorage IndexedDB</a> - most reliable browser storage</>,
            <><a href="/rx-storage-sqlite.html" target="_blank">RxStorage SQLite</a> - Electron, React-Native, Capacitor</>,
            <><a href="/rx-storage-filesystem-node.html" target="_blank">RxStorage Filesystem</a> (<a href="/rx-storage-filesystem-node.html" target="_blank">Node</a> + <a href="/rx-storage-filesystem-expo.html" target="_blank">Expo</a>)</>,
            <a href="/encryption.html" target="_blank">WebCrypto Encryption</a>,
            <a href="/fulltext-search.html" target="_blank">Fulltext Search</a>,
        ],
        cta: 'Get Pro',
        recommended: true,
    },
    {
        id: 'pro-plus',
        name: 'Pro Plus',
        description: 'Performance plugins & server adapters.',
        price: PRICE_PRO_PLUS_MONTHLY,
        per: 'month',
        priceSub: 'billed annually, unlimited developers',
        features: [
            'Everything in Pro',
            <><a href="/rx-storage-worker.html" target="_blank">RxStorage Worker</a> - main-thread offload</>,
            <a href="/rx-storage-shared-worker.html" target="_blank">RxStorage Shared Worker</a>,
            <a href="/rx-storage-sharding.html" target="_blank">RxStorage Sharding</a>,
            <a href="/rx-storage-memory-mapped.html" target="_blank">RxStorage Memory-Mapped</a>,
            <a href="/rx-storage-localstorage-meta-optimizer.html" target="_blank">Localstorage Meta Optimizer</a>,
            <a href="/query-optimizer.html" target="_blank">Query Optimizer</a>,
            <a href="/rx-server.html" target="_blank">RxServer adapters: Fastify, Koa</a>,
            <><a href="/logger.html" target="_blank">Logger plugin</a> (Compatible with Sentry)</>,
        ],
        cta: 'Get Pro Plus',
    },
    {
        id: 'corporate',
        name: 'Corporate',
        description: 'Pro Plus with consulting sessions.',
        price: PRICE_CORPORATE_YEARLY / 12,
        per: 'month',
        priceSub: 'billed annually, unlimited developers',
        features: [
            'Everything in Pro Plus',
            <a href="/consulting/" target="_blank">Consulting sessions</a>,
            'Architecture review & onboarding',
            'Named engineer',
            'Source code access',
            'Private support channel',
            'Code review of your RxDB integration',
            'Migration help',
            'Priority bug fixes & feature requests',
        ],
        cta: 'Get Corporate',
    },
];

const FORM_OPEN_EVENTS: Record<PricingTierId, string | undefined> = {
    'free': undefined,
    'pro': 'pro_form_open',
    'pro-plus': 'pro_plus_form_open',
    'corporate': 'corporate_form_open',
};

/**
 * Changes the content of one tier card. The price and the request
 * form always come from the tier with the same id.
 */
export type PricingTierOverride = {
    id: PricingTierId;
} & Partial<Pick<PricingTier, 'name' | 'description' | 'priceSub' | 'features' | 'notIncluded' | 'cta' | 'href' | 'recommended'>>;

/**
 * The pricing cards of the premium page. Tiers without a href
 * open their request form in a dialog.
 */
export function PricingTiers(props: {
    /**
     * (optional) Which tiers to show, in this order. A tier can be
     * given by its id or by an object that overrides parts of its content.
     * [default=all tiers]
     */
    tiers?: (PricingTierId | PricingTierOverride)[];
    className?: string;
    /**
     * (optional) On small screens, shows one tab per tier with its
     * price and only the card of the selected tab.
     * [default=false]
     */
    mobileTabs?: boolean;
}) {
    const [openDialog, setOpenDialog] = useState<PricingTierId | undefined>(undefined);
    const [activeTab, setActiveTab] = useState<PricingTierId | undefined>(undefined);
    const tiers: PricingTier[] = props.tiers
        ? props.tiers.flatMap(entry => {
            const override: PricingTierOverride = typeof entry === 'string' ? { id: entry } : entry;
            const base = PRICING_TIERS.find(tier => tier.id === override.id);
            if (!base) {
                return [];
            }
            const defined = Object.fromEntries(
                Object.entries(override).filter(([, value]) => typeof value !== 'undefined')
            );
            return [{ ...base, ...defined }];
        })
        : PRICING_TIERS;
    const openTier = (id: PricingTierId) => {
        const eventId = FORM_OPEN_EVENTS[id];
        if (eventId) {
            triggerTrackingEvent(eventId, 0.4);
        }
        setOpenDialog(id);
    };
    const close = () => setOpenDialog(undefined);

    const activeTier = tiers.find(tier => tier.id === activeTab) || tiers.find(tier => tier.recommended) || tiers[0];

    return <div className={'rxui-pricing-tiers' + (props.mobileTabs ? ' mobile-tabs' : '') + (props.className ? ' ' + props.className : '')}>
        {props.mobileTabs ? <div className="pricing-tabs" role="tablist">
            {tiers.map(tier => (
                <button
                    key={tier.id}
                    type="button"
                    role="tab"
                    aria-selected={tier.id === activeTier.id}
                    className={'pricing-tab' + (tier.id === activeTier.id ? ' active' : '')}
                    onClick={() => setActiveTab(tier.id)}
                >
                    <span className="pricing-tab-name">{tier.name}</span>
                    <span className="pricing-tab-price">${tier.price}</span>
                </button>
            ))}
        </div> : null}
        <div className="pricing-tiers">
            {tiers.map(tier => (
                <div key={tier.id} id={'tier-' + tier.id} className={'pricing-tier' + (tier.recommended ? ' pro-tier' : '') + (tier.id === activeTier.id ? ' tab-active' : '')}>
                    {tier.recommended ? <div className="badge-recommended">RECOMMENDED</div> : null}
                    <h3>{tier.name}</h3>
                    <p className="tier-desc">{tier.description}</p>
                    <span className="tier-price-prefix">{tier.pricePrefix ? tier.pricePrefix : <>&nbsp;</>}</span>
                    <div className="tier-price">${tier.price}<span>/ {tier.per}</span></div>
                    <div className="tier-price-sub">{tier.priceSub}</div>
                    <div className="tier-cta">
                        {
                            tier.href
                                ? <Button href={tier.href} style={{ width: '100%', whiteSpace: 'nowrap' }} icon={<IconChevronsRight />}>{tier.cta}</Button>
                                : <Button primary={tier.recommended} onClick={(e) => {
                                    e.preventDefault();
                                    openTier(tier.id);
                                }} style={{ width: '100%', whiteSpace: 'nowrap' }} icon={<IconChevronsRight />}>{tier.cta}</Button>
                        }
                    </div>
                    <div className="tier-includes-title">INCLUDES</div>
                    <ul className="tier-features">
                        {tier.features.map((feature, i) => <li key={i}>{feature}</li>)}
                        {(tier.notIncluded || []).map((feature, i) => <li key={'not-' + i} className="strikethrough">{feature}</li>)}
                    </ul>
                </div>
            ))}
        </div>
        <CorporateFormDialog open={openDialog === 'corporate'} onClose={close} />
        <ProFormDialog open={openDialog === 'pro'} onClose={close} />
        <ProPlusFormDialog open={openDialog === 'pro-plus'} onClose={close} />
    </div>;
}

/**
 * One line of text with the name and the price of each tier.
 * Each entry jumps to the card of its tier.
 */
export function PriceLine() {
    return <div className="rxui-price-line">
        {PRICING_TIERS.map(tier => (
            <a key={tier.id} href={'#tier-' + tier.id} className={tier.recommended ? 'recommended' : ''}>
                {tier.name} <b>${tier.price}</b>
            </a>
        ))}
    </div>;
}

function CorporateFormDialog({ onClose, open }) {
    return <IframeFormModal
        onClose={onClose}
        open={open}
        iframeUrl='https://webforms.pipedrive.com/f/63f2Y0mNbp1veI9X0QPYMmLKq4xeHmvN4OgxfmUyvIzLDQeAsTOFC3yLEP17TQWGNt'
        eventId='custom_package_form'
        focusEventType='premium_form_focus_x_sec'
    />;
}

function ProFormDialog({ onClose, open }) {
    return <IframeFormModal
        onClose={onClose}
        open={open}
        iframeUrl='https://webforms.pipedrive.com/f/6NclWCnYX2vvtF69NxoNKttBklqjCFyxArtY3ir4YZfLRDCIrBnCu3iewgluQcx5K3'
        eventId='pro_form'
        focusEventType='premium_form_focus_x_sec'
    />;
}

function ProPlusFormDialog({ onClose, open }) {
    return <IframeFormModal
        onClose={onClose}
        open={open}
        iframeUrl='https://webforms.pipedrive.com/f/ce8xmRLPWF5wdMuU49wkdta9IFUGbsVGfQpZZnnJUwJHhwztGs6jsqCnOaLFHaHhPJ'
        eventId='pro_plus_form'
        focusEventType='premium_form_focus_x_sec'
    />;
}
