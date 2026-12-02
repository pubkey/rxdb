import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_CODE_FIRST } from '../../../components/sem/pages/code-first';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/code-first.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_CODE_FIRST} />;
}
