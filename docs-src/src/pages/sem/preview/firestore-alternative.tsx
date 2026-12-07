import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_FIRESTORE_ALTERNATIVE } from '../../../components/sem/pages/firestore-alternative';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/firestore-alternative.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_FIRESTORE_ALTERNATIVE} />;
}
