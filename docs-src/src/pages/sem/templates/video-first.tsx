import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import { SEM_PAGE_VIDEO_FIRST } from '../../../components/sem/pages/video-first';

/**
 * The content of this page is defined as data in
 * src/components/sem/pages/video-first.ts
 */
export default function Page() {
    return <SemPageWithVariations data={SEM_PAGE_VIDEO_FIRST} />;
}
