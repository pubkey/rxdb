import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_PROOF_PREMIUM } from '../../../components/sem/pages/proof-premium';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/proof-premium.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_PROOF_PREMIUM} />;
}
