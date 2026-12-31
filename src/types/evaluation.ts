export interface RatingQuestion {
  id: string;
  columnKey: string;
  label: string;
  description: string;
  required: boolean;
  allowNA: boolean;
  enabled: boolean;
}

export interface CustomQuestion {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'rating' | 'choice';
  options?: string[];
  required: boolean;
  enabled: boolean;
}

export interface IntakeOption {
  ym: string;
  label: string;
  serial: number;
}

export interface FormConfig {
  title: string;
  subtitle: string;
  welcomeNote: string;
  thankYouTitle: string;
  thankYouMessage: string;
  showFacilitiesSection: boolean;
  showProgrammeSection: boolean;
  courses: string[];
  subjectsByCourse: Record<string, string[]>;
  intakes: IntakeOption[];
  leadQuestions: RatingQuestion[];
  facQuestions: RatingQuestion[];
  customQuestions: CustomQuestion[];
  updatedAt: string;
  updatedBy: string;
}

export interface EvaluationSubmission {
  id: string;
  course: string;
  intakeLabel: string;
  intakeYm: string;
  intakeSerial: number;
  subject: string;
  lecturer: string;
  leadScores: Array<number | null>;
  facScores: Array<number | null>;
  commentsLecturer: string;
  suggestions: string;
  followUpCourse: string;
  recommendProg: string;
  otherComments: string;
  customAnswers?: Record<string, string>;
  leadAvg: number;
  leadPct: number;
  facPct: number;
  sessionKey: string;
  submittedAt: string;
  syncedToSheet: boolean;
  syncedAt?: string;
}

export interface SessionSummary {
  key: string;
  course: string;
  intakeSerial: number;
  intakeYm: string;
  intakeLabel: string;
  subject: string;
  lecturer: string;
  count: number;
  leadSums: number[];
  leadCnts: number[];
  leadDistFlat: number[]; // length 30: [q0_1..q0_5, ..., q5_1..q5_5]
  facSums: number[];
  facCnts: number[];
  recYes: number;
  recNo: number;
  comments: string[];
  suggestions: string[];
  otherComments: string[];
  followUps: string[];
  source?: 'historical' | 'live' | 'merged';
  liveCount?: number;
}

export interface HistoricalCourseBatch {
  id: string;
  course: string;
  sessionCount: number;
  responseCount: number;
  sessions: SessionSummary[];
  updatedAt?: string;
}

export interface LecturerProfile {
  id: string;
  name: string;
  fullName: string;
  email: string;
  courses: string[];
  historicalResponses: number;
  active: boolean;
  updatedAt?: string;
}

export interface PublicLecturerOption {
  name: string;
  courses: string[];
  historicalResponses: number;
}

export interface WorkspaceSettings {
  spreadsheetId: string;
  spreadsheetTitle: string;
  evaluationsTab: string;
  lecturersTab: string;
  googleClientId: string;
  appsScriptWebhookUrl: string;
  senderOrgName: string;
  defaultEmailSubject: string;
  defaultEmailBody: string;
  lastSheetSyncAt?: string;
  updatedAt?: string;
}

export interface EmailLog {
  id: string;
  lecturer: string;
  recipientEmail: string;
  sessionKey: string;
  sessionLabel: string;
  subject: string;
  responseCount: number;
  leadAvg: number;
  sentAt: string;
  sentByEmail: string;
  sentByUid: string;
}

export interface LecturerAnalyticsRow {
  lecturer: string;
  courses: string[];
  subjects: string[];
  sessionCount: number;
  responseCount: number;
  leadAvg: number;
  leadPct: number;
  facPct: number | null;
  recRate: number | null;
  dimAvgs: Array<number | null>;
  strongestDim: string;
  weakestDim: string;
  trendDelta: number | null;
  latestIntake: string;
  latestIntakeYm: string;
}
