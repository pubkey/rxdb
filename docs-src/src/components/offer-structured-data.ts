/**
 * Shared schema.org fields for the Offer structured data
 * of RxDB Premium. Google reports the missing fields
 * 'hasMerchantReturnPolicy' and 'shippingDetails' on an
 * Offer that does not have them.
 *
 * Premium is a software license with digital delivery:
 * license fees are not refundable and there is no
 * shipping cost. The access token is not sent out
 * instantly, a human reviews each order first, which
 * takes about 6 hours. Google only accepts days as the
 * unit, so the handling time is 0 to 1 day.
 */
const OFFER_COUNTRIES = ['US', 'DE'];

export const OFFER_RETURN_POLICY = {
    '@type': 'MerchantReturnPolicy',
    'applicableCountry': OFFER_COUNTRIES,
    'returnPolicyCategory': 'https://schema.org/MerchantReturnNotPermitted',
};

export function offerShippingDetails(currency: string) {
    return {
        '@type': 'OfferShippingDetails',
        'shippingRate': {
            '@type': 'MonetaryAmount',
            'value': 0,
            'currency': currency,
        },
        'shippingDestination': {
            '@type': 'DefinedRegion',
            'addressCountry': OFFER_COUNTRIES,
        },
        'deliveryTime': {
            '@type': 'ShippingDeliveryTime',
            'handlingTime': {
                '@type': 'QuantitativeValue',
                'minValue': 0,
                'maxValue': 1,
                'unitCode': 'DAY',
            },
            'transitTime': {
                '@type': 'QuantitativeValue',
                'minValue': 0,
                'maxValue': 0,
                'unitCode': 'DAY',
            },
        },
    };
}
