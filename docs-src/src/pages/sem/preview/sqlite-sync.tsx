import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_SQLITE_SYNC } from '../../../components/sem/pages/sqlite-sync';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/sqlite-sync.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_SQLITE_SYNC} />;
}
