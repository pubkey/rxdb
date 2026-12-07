import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_PROBLEM_SOLUTION } from '../../../components/sem/pages/problem-solution';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/problem-solution.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_PROBLEM_SOLUTION} />;
}
