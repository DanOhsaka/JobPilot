export type ApplicationStatus =
  | "queued"
  | "searching"
  | "applying"
  | "submitted"
  | "awaiting_response"
  | "interview"
  | "offer"
  | "rejected"
  | "needs_attention"
  | "failed";

export type TimelineEvent = {
  id: string;
  at: string;
  type: string;
  message: string;
  meta?: Record<string, string | number | boolean | null>;
};

export type JobListing = {
  id: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  salary?: string;
  source: string;
  url: string;
  description: string;
  requirements: string[];
  postedAt: string;
  matchScore: number;
};

export type Application = {
  id: string;
  jobId: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  source: string;
  url: string;
  status: ApplicationStatus;
  matchScore: number;
  appliedAt?: string;
  updatedAt: string;
  createdAt: string;
  notes: string;
  coverLetter?: string;
  /** Job-tailored resume text used for apply + self-email / CSV. */
  tailoredResume?: string;
  resumeVersion: string;
  resumeFileName?: string;
  resumeExcerpt?: string;
  /** True when cover letter + resume were SMTP'd to the user's own Gmail. */
  emailedToSelf?: boolean;
  confirmationId?: string;
  timeline: TimelineEvent[];
};

/** Durable row for CSV export / local data/applications-artifacts.csv */
export type ApplicationArtifact = {
  applicationId: string;
  jobId: string;
  title: string;
  company: string;
  url: string;
  appliedAt: string;
  coverLetter: string;
  tailoredResume: string;
  resumeExcerpt: string;
  resumeFileName?: string;
};

export type EmailMessage = {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  receivedAt: string;
  applicationId?: string;
  company?: string;
  needsResponse: boolean;
  responded: boolean;
  responseDraft?: string;
  responseSentAt?: string;
  responseBody?: string;
  labels: string[];
};

export type AppNotification = {
  id: string;
  type: "application_submitted" | "email_needs_response" | "email_replied" | "status_update" | "automation";
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  applicationId?: string;
  emailId?: string;
};

export type WorkMode = "remote" | "onsite" | "hybrid";

export type UserProfile = {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedIn?: string;
  portfolio?: string;
  headline: string;
  summary: string;
  skills: string[];
  yearsExperience: number;
  resumeText: string;
  resumeFileName?: string;
  resumeUploadedAt?: string;
  /** Role titles to search/apply for — Software Engineer family by default. */
  preferredTitles: string[];
  preferredLocations: string[];
  /** @deprecated Prefer workModes; kept for older saved profiles. */
  remoteOnly: boolean;
  /** Allowed work modes — automation only applies when a listing matches one. */
  workModes?: WorkMode[];
  /** When true, skip part-time / contract / internship-only listings. */
  requireFullTime?: boolean;
  /** When true (default), only keep US / Remote US listings. */
  usOnly?: boolean;
  preferNewGrad?: boolean;
  minSalary?: number;
};

export type AutomationSettings = {
  autoSearch: boolean;
  autoApply: boolean;
  maxApplicationsPerRun: number;
  maxApplicationsPerDay: number;
  minMatchScore: number;
  gmailWatchEnabled: boolean;
  autoReplyEmails: boolean;
  requireReplyApproval: boolean;
  notifyOnSubmit: boolean;
  notifyOnEmail: boolean;
  demoMode: boolean;
  continuousEnabled: boolean;
  continuousIntervalMinutes: number;
  gmailUser?: string;
  /** Gmail App Password — prefer Vercel env GMAIL_APP_PASSWORD for durability */
  gmailAppPassword?: string;
};

export type AppData = {
  profile: UserProfile;
  settings: AutomationSettings;
  jobs: JobListing[];
  applications: Application[];
  emails: EmailMessage[];
  notifications: AppNotification[];
  /** Cover letters + tailored resumes for CSV download on ephemeral hosts. */
  artifacts?: ApplicationArtifact[];
  lastAutomationRun?: string;
  nextScheduledRun?: string;
  applicationsDayKey?: string;
  applicationsToday?: number;
  /** ISO timestamp of last durable write — used to reconcile browser cache vs server. */
  savedAt?: string;
};
