import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_LEAD_GEN } from '../../../components/sem/pages/lead-gen';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/lead-gen.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_LEAD_GEN} />;
}
