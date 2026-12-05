import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_INTERACTIVE_DEMO } from '../../../components/sem/pages/interactive-demo';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/interactive-demo.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_INTERACTIVE_DEMO} />;
}
