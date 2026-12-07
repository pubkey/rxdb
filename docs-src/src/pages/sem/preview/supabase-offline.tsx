import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_SUPABASE_OFFLINE } from '../../../components/sem/pages/supabase-offline';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/supabase-offline.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_SUPABASE_OFFLINE} />;
}
