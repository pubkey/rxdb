import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_VERSUS } from '../../../components/sem/pages/versus';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/versus.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_VERSUS} />;
}
