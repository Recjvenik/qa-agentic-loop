export type Priority = 'P0' | 'P1' | 'P2';
export type TestType = 'positive' | 'negative' | 'data-integrity' | 'api-contract' | 'accessibility' | 'regression';
export type ReviewStatus = 'pending_review' | 'approved' | 'needs_changes' | 'rejected';
export type CaseStatus = 'not_generated' | 'generated' | 'passed' | 'failed' | 'flaky';

export interface TestCase {
  id: string;
  storyId: string;
  title: string;
  source: string;
  priority: Priority;
  testType?: TestType;
  steps: string[];
  expected: string;
  status?: CaseStatus;
  specFile?: string;
  reviewStatus?: ReviewStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}
