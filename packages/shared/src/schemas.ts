import { z } from "zod";

/** How strongly a skill is backed up. GitHub-verified beats a project, which beats a bare claim. */
export const EvidenceLevel = z.enum(["claimed", "project", "github"]);
export type EvidenceLevel = z.infer<typeof EvidenceLevel>;

export const Cgpa = z.object({
  value: z.number().min(0).max(100),
  /** 10 or 4 for CGPA, 100 for a percentage. */
  scale: z.union([z.literal(4), z.literal(10), z.literal(100)]),
});
export type Cgpa = z.infer<typeof Cgpa>;

export const Education = z.object({
  degree: z.string().trim().max(80).nullable(),
  branch: z.string().trim().max(80).nullable(),
  institution: z.string().trim().max(160).nullable(),
  /** Graduation (passing-out) year, e.g. 2026. */
  batch: z.number().int().min(1990).max(2100).nullable(),
  cgpa: Cgpa.nullable(),
  activeBacklogs: z.number().int().min(0).max(99).nullable(),
});
export type Education = z.infer<typeof Education>;

export const ProfileSkill = z.object({
  name: z.string().trim().min(1).max(60),
  evidence: EvidenceLevel,
});
export type ProfileSkill = z.infer<typeof ProfileSkill>;

export const Project = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(""),
  skills: z.array(z.string().trim().max(60)).max(30).default([]),
  url: z.string().url().max(500).nullable().default(null),
});
export type Project = z.infer<typeof Project>;

export const WorkMode = z.enum(["onsite", "hybrid", "remote"]);
export type WorkMode = z.infer<typeof WorkMode>;
export const JobType = z.enum(["internship", "full_time"]);
export type JobType = z.infer<typeof JobType>;

export const Preferences = z.object({
  roles: z.array(z.string().trim().max(60)).max(10).default([]),
  /** Canonical city names from the gazetteer, plus "Remote". */
  locations: z.array(z.string().trim().max(60)).max(20).default([]),
  modes: z.array(WorkMode).default([]),
  jobTypes: z.array(JobType).default([]),
  minStipendMonthly: z.number().int().min(0).nullable().default(null),
  minCtcLpa: z.number().min(0).nullable().default(null),
});
export type Preferences = z.infer<typeof Preferences>;

/** Contact details the user chooses to put on their resume and in autofill. Never sent to AI. */
export const Contact = z.object({
  email: z.string().trim().email().max(200).nullable().default(null),
  phone: z.string().trim().max(30).nullable().default(null),
  linkedinUrl: z.string().trim().url().max(300).nullable().default(null),
  portfolioUrl: z.string().trim().url().max(300).nullable().default(null),
  city: z.string().trim().max(60).nullable().default(null),
});
export type Contact = z.infer<typeof Contact>;

export const Profile = z.object({
  fullName: z.string().trim().max(120).nullable(),
  education: Education,
  skills: z.array(ProfileSkill).max(80),
  projects: z.array(Project).max(20),
  experienceMonths: z.number().int().min(0).max(600).default(0),
  githubUsername: z.string().trim().max(60).nullable().default(null),
  preferences: Preferences,
  contact: Contact.optional(),
});
export type Profile = z.infer<typeof Profile>;

export const Level = z.enum(["intern", "new_grad", "junior", "not_fresher", "unknown"]);
export type Level = z.infer<typeof Level>;

export const JobLocation = z.object({
  city: z.string().nullable(),
  country: z.string().nullable(),
  remote: z.boolean(),
});
export type JobLocation = z.infer<typeof JobLocation>;

/** Structured facts pulled out of a job description. `null` means "the JD doesn't say". */
export const JobStructured = z.object({
  level: Level,
  batches: z.array(z.number().int()).nullable(),
  experienceYears: z.object({ min: z.number().min(0), max: z.number().min(0).nullable() }).nullable(),
  degrees: z.array(z.string()).nullable(),
  branches: z.array(z.string()).nullable(),
  minCgpa: Cgpa.nullable(),
  maxActiveBacklogs: z.number().int().min(0).nullable(),
  mustHaveSkills: z.array(z.string()),
  niceToHaveSkills: z.array(z.string()),
  locations: z.array(JobLocation),
  mode: z.enum(["onsite", "hybrid", "remote", "unknown"]),
  jobType: z.enum(["internship", "full_time", "unknown"]),
  pay: z.object({
    stipendMonthlyInr: z.number().nullable(),
    ctcLpaMin: z.number().nullable(),
    ctcLpaMax: z.number().nullable(),
  }),
  /** True when a "remote" role clearly needs non-Indian work authorization. */
  requiresForeignWorkAuth: z.boolean(),
  deadline: z.string().nullable(),
  /** Plain-language notes about vague or contradictory wording. */
  ambiguities: z.array(z.string()),
});
export type JobStructured = z.infer<typeof JobStructured>;

export const emptyJobStructured = (): JobStructured => ({
  level: "unknown",
  batches: null,
  experienceYears: null,
  degrees: null,
  branches: null,
  minCgpa: null,
  maxActiveBacklogs: null,
  mustHaveSkills: [],
  niceToHaveSkills: [],
  locations: [],
  mode: "unknown",
  jobType: "unknown",
  pay: { stipendMonthlyInr: null, ctcLpaMin: null, ctcLpaMax: null },
  requiresForeignWorkAuth: false,
  deadline: null,
  ambiguities: [],
});

export const ApplicationStatus = z.enum(["saved", "applied", "interview", "offer", "rejected", "withdrawn"]);
export type ApplicationStatus = z.infer<typeof ApplicationStatus>;

export const DismissReason = z.enum(["location", "pay", "role", "company", "skills", "not_eligible", "other"]);
export type DismissReason = z.infer<typeof DismissReason>;
