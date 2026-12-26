import { z } from 'zod';

export const MarginsSchema = z.object({
  top: z.number().min(1).max(6),
  bottom: z.number().min(1).max(6),
  right: z.number().min(1).max(6),
  left: z.number().min(1).max(6),
  toleranceCm: z.number().min(0.01).max(0.5)
});

export const LanguageRuleSchema = z.object({
  marginsCm: MarginsSchema,
  fonts: z.object({
    body: z.string().min(1),
    latinInBody: z.string().optional(),
    arabicInBody: z.string().optional()
  }),
  sizesPt: z.object({
    coverTitle: z.number().min(10).max(36),
    dedicationTitle: z.number().min(10).max(36),
    dedicationBody: z.number().min(10).max(30),
    declarationTitle: z.number().min(10).max(30),
    declarationBody: z.number().min(8).max(24),
    chapterHeading: z.number().min(10).max(30),
    subheading: z.number().min(10).max(26),
    body: z.number().min(8).max(24),
    tableDefault: z.number().min(8).max(20),
    tableMin: z.number().min(6).max(16),
    footnote: z.number().min(8).max(16)
  }),
  lineSpacing: z.object({
    body: z.number().min(1).max(2.5),
    headings: z.number().min(1).max(2.5),
    captions: z.number().min(1).max(2.5),
    references: z.number().min(1).max(2.5)
  }),
  frontMatterNumberFormat: z.enum(['arabicAbjad', 'lowerRoman']),
  tocPlacement: z.enum(['start', 'end'])
});

export const RulesConfigSchema = z.object({
  guideVersion: z.string().min(1),
  effectiveDate: z.string().min(1),
  authorityAr: z.string().min(1),
  authorityEn: z.string().min(1),
  maxBodyPages: z.number().int().min(50).max(1000),
  paper: z.object({
    name: z.string().min(1),
    widthMm: z.number().positive(),
    heightMm: z.number().positive(),
    widthTwips: z.number().int().positive(),
    heightTwips: z.number().int().positive(),
    toleranceTwips: z.number().int().min(10).max(500)
  }),
  arabic: LanguageRuleSchema,
  english: LanguageRuleSchema,
  shared: z.object({
    firstLineIndentCm: z.number().min(0).max(3),
    chapterTopBlankLines: z.number().int().min(0).max(15),
    chapterTopSpacePt: z.number().min(0).max(200),
    requireBlackTextOnly: z.boolean(),
    requireWesternDigitsOnly: z.boolean(),
    tableCaptionPosition: z.enum(['above', 'below']),
    figureCaptionPosition: z.enum(['above', 'below']),
    centerTablesAndFigures: z.boolean(),
    abstractMinWords: z.number().int().min(50).max(1000),
    abstractTargetMaxWords: z.number().int().min(100).max(2000),
    abstractHardMaxWords: z.number().int().min(100).max(3000),
    requireKeywordsBothLanguages: z.boolean(),
    singleLanguageDeclaration: z.boolean(),
    apaEdition: z.string().min(1),
    forbidAcademicTitlesInReferences: z.boolean(),
    footnoteSeparatorLengthCm: z.number().min(1).max(15)
  })
});

export const ProgramSchema = z.object({
  id: z.string().min(1),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  degreeEn: z.string().min(1),
  degreeAr: z.string().min(1)
});

export const FacultySchema = z.object({
  id: z.string().min(1),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  programs: z.array(ProgramSchema).min(1)
});

export const FacultiesConfigSchema = z.object({
  updatedAt: z.string().min(1),
  faculties: z.array(FacultySchema).min(1)
});

export const TextsConfigSchema = z.object({
  supportEmail: z.string().email(),
  universityNameAr: z.string().min(1),
  universityNameEn: z.string().min(1),
  deanshipNameAr: z.string().min(1),
  deanshipNameEn: z.string().min(1),
  cityCountryAr: z.string().min(1),
  cityCountryEn: z.string().min(1),
  declarationArMale: z.string().min(20),
  declarationArFemale: z.string().min(20),
  declarationEn: z.string().min(20),
  macFontWarningAr: z.string().min(10),
  macFontWarningEn: z.string().min(10)
});

const SAFE_GH_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

export const UpdateSourceConfigSchema = z.object({
  enabled: z.boolean(),
  githubOwner: z.string().min(1),
  githubRepo: z.string().min(1),
  branch: z.string().min(1).default('main'),
  customConfigBaseUrl: z.string().url().optional()
});

export type RulesConfig = z.infer<typeof RulesConfigSchema>;
export type FacultiesConfig = z.infer<typeof FacultiesConfigSchema>;
export type FacultyItem = z.infer<typeof FacultySchema>;
export type ProgramItem = z.infer<typeof ProgramSchema>;
export type TextsConfig = z.infer<typeof TextsConfigSchema>;
export type UpdateSourceConfig = z.infer<typeof UpdateSourceConfigSchema>;

export function isConfiguredGithubRepo(cfg: UpdateSourceConfig): boolean {
  if (!cfg.enabled) return false;
  if (cfg.customConfigBaseUrl) return true;
  if (
    cfg.githubOwner === 'YOUR_GITHUB_USERNAME' ||
    cfg.githubOwner.startsWith('<') ||
    cfg.githubRepo.startsWith('<')
  ) {
    return false;
  }
  return SAFE_GH_SLUG_RE.test(cfg.githubOwner) && SAFE_GH_SLUG_RE.test(cfg.githubRepo);
}

export function resolveGithubConfigBaseUrl(cfg: UpdateSourceConfig): string {
  if (cfg.customConfigBaseUrl) {
    return cfg.customConfigBaseUrl.replace(/\/+$/, '');
  }
  return `https://raw.githubusercontent.com/${cfg.githubOwner}/${cfg.githubRepo}/${cfg.branch}/public/config`;
}

export const OptionalArabicIndexIds = [
  'idx_quran',
  'idx_hadith',
  'idx_poetry',
  'idx_proverbs',
  'idx_figures_people',
  'idx_tribes',
  'idx_places',
  'idx_hijri_gregorian'
] as const;

export type OptionalArabicIndexId = (typeof OptionalArabicIndexIds)[number];

export interface DefinitionEntry {
  term: string;
  definition: string;
}

export interface RefereeEntry {
  name: string;
  specialty: string;
  workplace: string;
}

export interface ThesisFormValues {
  thesisLanguage: 'ar' | 'en';
  studentNameAr: string;
  studentNameEn: string;
  studentId: string;
  studentGender: 'male' | 'female';
  facultyId: string;
  programId: string;
  customFacultyAr?: string;
  customFacultyEn?: string;
  customProgramAr?: string;
  customProgramEn?: string;
  degreeEn: string;
  degreeAr: string;
  titleAr: string;
  titleEn: string;
  supervisorNameAr: string;
  supervisorNameEn: string;
  supervisorRankAr: string;
  supervisorRankEn: string;
  hasCoSupervisor: boolean;
  coSupervisorNameAr: string;
  coSupervisorNameEn: string;
  chairRank: string;
  chairName: string;
  internalExaminerRank: string;
  internalExaminerName: string;
  externalExaminerRank: string;
  externalExaminerName: string;
  hijriYear: string;
  gregorianYear: string;
  defenseDate: string;
  includeDedication: boolean;
  dedicationText: string;
  includeAcknowledgements: boolean;
  acknowledgementsText: string;
  includeAbbreviations: boolean;
  definitions: DefinitionEntry[];
  abstractAr: string;
  keywordsAr: string;
  abstractEn: string;
  keywordsEn: string;
  referees: RefereeEntry[];
  studyProblem: string;
  studyQuestions: string;
  studyHypotheses: string;
  studyObjectives: string;
  studySignificance: string;
  studyLimitations: string;
  studyMethodology: string;
  studyPopulation: string;
  studySample: string;
  referencesText: string;
  appendix1Title: string;
  optionalArabicIndexes: OptionalArabicIndexId[];
}

export const DEFAULT_FORM_VALUES: ThesisFormValues = {
  thesisLanguage: 'ar',
  studentNameAr: '',
  studentNameEn: '',
  studentId: '',
  studentGender: 'male',
  facultyId: 'sci-tech',
  programId: 'cs',
  degreeEn: 'M.Sc.',
  degreeAr: 'الماجستير في العلوم',
  titleAr: '',
  titleEn: '',
  supervisorNameAr: '',
  supervisorNameEn: '',
  supervisorRankAr: 'د.',
  supervisorRankEn: 'Dr.',
  hasCoSupervisor: false,
  coSupervisorNameAr: '',
  coSupervisorNameEn: '',
  chairRank: 'د.',
  chairName: '',
  internalExaminerRank: 'د.',
  internalExaminerName: '',
  externalExaminerRank: 'د.',
  externalExaminerName: '',
  hijriYear: '1447',
  gregorianYear: '2026',
  defenseDate: '',
  includeDedication: true,
  dedicationText: '',
  includeAcknowledgements: true,
  acknowledgementsText: '',
  includeAbbreviations: true,
  definitions: [],
  abstractAr: '',
  keywordsAr: '',
  abstractEn: '',
  keywordsEn: '',
  referees: [],
  studyProblem: '',
  studyQuestions: '',
  studyHypotheses: '',
  studyObjectives: '',
  studySignificance: '',
  studyLimitations: '',
  studyMethodology: '',
  studyPopulation: '',
  studySample: '',
  referencesText: '',
  appendix1Title: '',
  optionalArabicIndexes: []
};
