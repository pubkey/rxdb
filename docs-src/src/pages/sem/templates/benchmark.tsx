import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_BENCHMARK } from '../../../components/sem/pages/benchmark';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/benchmark.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_BENCHMARK} />;
}
