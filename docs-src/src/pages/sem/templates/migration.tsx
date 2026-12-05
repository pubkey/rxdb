import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_MIGRATION } from '../../../components/sem/pages/migration';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/migration.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_MIGRATION} />;
}
