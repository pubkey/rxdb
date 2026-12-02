import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_USE_CASE } from '../../../components/sem/pages/use-case';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/use-case.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_USE_CASE} />;
}
