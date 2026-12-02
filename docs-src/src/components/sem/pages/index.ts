import type { SemPageData } from '../sem-page-types';
import { SEM_PAGE_CODE_FIRST } from './code-first';
import { SEM_PAGE_ALTERNATIVE } from './alternative';
import { SEM_PAGE_PROBLEM_SOLUTION } from './problem-solution';
import { SEM_PAGE_USE_CASE } from './use-case';
import { SEM_PAGE_PROOF_PREMIUM } from './proof-premium';
import { SEM_PAGE_MIGRATION } from './migration';
import { SEM_PAGE_INTERACTIVE_DEMO } from './interactive-demo';
import { SEM_PAGE_VERSUS } from './versus';
import { SEM_PAGE_LEAD_GEN } from './lead-gen';
import { SEM_PAGE_BENCHMARK } from './benchmark';
import { SEM_PAGE_VIDEO_FIRST } from './video-first';

/**
 * The SEM page templates, defined as data. Each one is rendered at
 * /sem/templates/<key> and can be used as the base of a runtime page
 * with { "template": "<key>" } in the data from the events worker.
 */
export const SEM_PAGE_TEMPLATES: { [key: string]: SemPageData; } = {
    'code-first': SEM_PAGE_CODE_FIRST,
    'alternative': SEM_PAGE_ALTERNATIVE,
    'problem-solution': SEM_PAGE_PROBLEM_SOLUTION,
    'use-case': SEM_PAGE_USE_CASE,
    'proof-premium': SEM_PAGE_PROOF_PREMIUM,
    'migration': SEM_PAGE_MIGRATION,
    'interactive-demo': SEM_PAGE_INTERACTIVE_DEMO,
    'versus': SEM_PAGE_VERSUS,
    'lead-gen': SEM_PAGE_LEAD_GEN,
    'benchmark': SEM_PAGE_BENCHMARK,
    'video-first': SEM_PAGE_VIDEO_FIRST,
};
