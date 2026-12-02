import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_ALTERNATIVE } from '../../../components/sem/pages/alternative';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/alternative.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_ALTERNATIVE} />;
}
