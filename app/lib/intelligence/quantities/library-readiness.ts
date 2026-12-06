/** Setup-time review against customer-declared normal work, not a universal
 * bill of materials. Input inventory includes unmapped draft components. */
import { auditLibraryNames, type NameRecord } from './library-naming';
import { ensure, id, text, unique, choice, record } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
export type TypicalRequirement = {
  id: string;
  concept: string;
  system: string;
  kind: NameRecord['kind'];
  unit: string;
  description: string;
  applicability: 'usual' | 'conditional';
  profile: string | null;
  specification: string | null;
};
export type TypicalJob = {
  id: string;
  name: string;
  trade: string;
  requirements: TypicalRequirement[];
};
export type SetupItem = { name: NameRecord; ruleReviewed: boolean; mappingReviewed: boolean };
const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
export function reviewLibraryReadiness(companyId: string, items: SetupItem[], jobs: TypicalJob[]) {
  id(companyId, 'company');
  ensure(items.length <= 1000 && jobs.length <= 50, 'setup inventory');
  unique(jobs, (j) => id(j.id, 'job type'), 'job types');
  const audit = auditLibraryNames(items.map((i) => i.name));
  for (const i of items) {
    record(i, 'setup item', ['name', 'ruleReviewed', 'mappingReviewed']);
    ensure(
      typeof i.ruleReviewed === 'boolean' && typeof i.mappingReviewed === 'boolean',
      'review status',
    );
  }
  const rows = jobs.map((j) => {
    record(j, 'typical job', ['id', 'name', 'trade', 'requirements']);
    text(j.name, 'job name', 200);
    text(j.trade, 'trade', 200);
    ensure(j.requirements.length <= 100, 'typical requirements');
    unique(j.requirements, (r) => id(r.id, 'requirement'), 'typical requirement IDs');
    const requirements = j.requirements.map((r) => {
      record(r, 'typical requirement', [
        'id',
        'concept',
        'system',
        'kind',
        'unit',
        'description',
        'applicability',
        'profile',
        'specification',
      ]);
      id(r.concept, 'concept');
      id(r.system, 'system');
      text(r.unit, 'unit', 30);
      text(r.description, 'description', 200);
      choice(r.kind, 'kind', ['product', 'labour', 'service']);
      choice(r.applicability, 'applicability', ['usual', 'conditional']);
      for (const v of [r.profile, r.specification]) if (v !== null) text(v, 'attribute', 200);
      const matches = items.filter(
        (i) =>
          norm(i.name.trade) === norm(j.trade) &&
          i.name.concept === r.concept &&
          i.name.system === r.system &&
          i.name.kind === r.kind &&
          i.name.unit === r.unit &&
          (r.profile === null ||
            (i.name.profile !== null && norm(i.name.profile) === norm(r.profile))) &&
          (r.specification === null ||
            (i.name.specification !== null &&
              norm(i.name.specification) === norm(r.specification))),
      );
      const ready = matches.filter(
        (i) =>
          i.mappingReviewed &&
          i.ruleReviewed &&
          !(
            r.system === 'longrun' &&
            r.kind === 'product' &&
            ['cover', 'roof_area'].includes(r.concept) &&
            !i.name.profile
          ) &&
          audit
            .find((a) => a.libraryId === i.name.libraryId && a.itemId === i.name.itemId)!
            .issues.every(
              (x) =>
                x === 'shared-name-or-alias' ||
                (x === 'profile-missing' &&
                  r.profile === null &&
                  !['cover', 'roof_area'].includes(r.concept)),
            ),
      );
      const state = ready.length
        ? 'covered'
        : matches.length
          ? 'needs-setup-review'
          : r.applicability === 'usual'
            ? 'possible-gap'
            : 'conditional-gap';
      return {
        requirement: r,
        state,
        compatibleItems: matches.map((i) => ({
          libraryId: i.name.libraryId,
          itemId: i.name.itemId,
        })),
        suggestion:
          state === 'possible-gap' || state === 'conditional-gap'
            ? {
                name: [j.trade, r.system, r.description, r.profile, r.specification, r.kind, r.unit]
                  .filter(Boolean)
                  .join(' — '),
                question:
                  'Do you normally supply or price this component separately? Confirm scope, product and calculation rules before adding it.',
                createAuthorized: false as const,
              }
            : null,
      };
    });
    return { jobType: j.id, name: j.name, requirements };
  });
  const itemAdvice = items.map((i, k) => {
    const typicalJobIds = rows
      .filter((j) =>
        j.requirements.some((r) =>
          r.compatibleItems.some(
            (m) => m.libraryId === i.name.libraryId && m.itemId === i.name.itemId,
          ),
        ),
      )
      .map((j) => j.jobType);
    const issues = audit[k].issues.filter(
      (issue) =>
        issue !== 'profile-missing' ||
        ['cover', 'roof_area'].includes(i.name.concept) ||
        jobs.some((j) =>
          j.requirements.some(
            (r) => r.concept === i.name.concept && r.system === i.name.system && r.profile !== null,
          ),
        ),
    );
    const questions: string[] = [];
    if (!i.mappingReviewed)
      questions.push('Which product, labour or service concept does this component represent?');
    if (!i.ruleReviewed)
      questions.push('Confirm the measurement basis, unit and material calculation rules.');
    if (issues.includes('generic-item-name') || issues.includes('generic-library-name'))
      questions.push('Can the name describe the trade, product or service more specifically?');
    if (issues.includes('shared-name-or-alias'))
      questions.push(
        'Which supplier, profile or service scope distinguishes these similarly named entries?',
      );
    if (issues.includes('profile-missing') || issues.includes('specification-missing'))
      questions.push('Which product specification or profile applies?');
    if (!typicalJobIds.length)
      questions.push(
        'Which of your usual job types uses this component, if any? Keep specialist items even if rarely used.',
      );
    return {
      ...audit[k],
      issues,
      mappingReviewed: i.mappingReviewed,
      ruleReviewed: i.ruleReviewed,
      typicalJobIds,
      questions,
    };
  });
  const setupQuestions = jobs.length
    ? []
    : [
        'Describe the types of jobs your business regularly quotes, including material systems and services you supply.',
      ];
  const result = {
    companyId,
    jobTypes: rows,
    itemAdvice,
    setupQuestions,
    writeAuthorized: false as const,
    automaticMatchAuthorized: false as const,
  };
  return JSON.parse(canonicalJson({ ...result, fingerprint: digest(result) })) as typeof result & {
    fingerprint: string;
  };
}
