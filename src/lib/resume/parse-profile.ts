import type { UserProfile } from "../types";

const SKILL_HINTS = [
  "JavaScript",
  "TypeScript",
  "Python",
  "Java",
  "C++",
  "C#",
  "Go",
  "Rust",
  "React",
  "Next.js",
  "NextJS",
  "Node.js",
  "Node",
  "Angular",
  "Vue",
  "Svelte",
  "Tailwind",
  "HTML",
  "CSS",
  "SQL",
  "Postgres",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Redis",
  "AWS",
  "Azure",
  "GCP",
  "Docker",
  "Kubernetes",
  "Git",
  "Linux",
  "Playwright",
  "Cypress",
  "Jest",
  "GraphQL",
  "REST",
  "Express",
  "Django",
  "Flask",
  "Spring",
  "Kotlin",
  "Swift",
  "PHP",
  "Ruby",
  "Rails",
  "Figma",
  "UI/UX",
  "Machine Learning",
  "TensorFlow",
  "PyTorch",
];

const TITLE_HINTS = [
  "Software Engineer",
  "Full Stack Engineer",
  "Full-Stack Engineer",
  "Frontend Engineer",
  "Front-End Engineer",
  "Backend Engineer",
  "Back-End Engineer",
  "Web Developer",
  "Full Stack Developer",
  "Frontend Developer",
  "Backend Developer",
  "Automation Engineer",
  "DevOps Engineer",
  "Data Engineer",
  "Mobile Engineer",
  "iOS Engineer",
  "Android Engineer",
  "Platform Engineer",
  "SWE",
  "New Grad Software Engineer",
  "SRE",
  "Site Reliability Engineer",
];

function firstNonEmptyLines(text: string, limit = 12): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, limit);
}

function looksLikeName(line: string): boolean {
  if (line.length < 3 || line.length > 60) return false;
  if (/@|https?:\/\/|www\./i.test(line)) return false;
  if (/\d{3,}/.test(line)) return false;
  if (/^(resume|curriculum|cv|profile|experience|education|skills|summary|objective)\b/i.test(line)) {
    return false;
  }
  const words = line.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w));
}

function extractEmail(text: string): string | undefined {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match?.[0];
}

function extractPhone(text: string): string | undefined {
  const match = text.match(
    /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/
  );
  return match?.[0]?.trim();
}

function extractLinkedIn(text: string): string | undefined {
  const match = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/i);
  if (match) return match[0].replace(/\/$/, "");
  const handle = text.match(/linkedin\.com\/in\/([A-Za-z0-9_-]+)/i);
  if (handle?.[1]) return `https://linkedin.com/in/${handle[1]}`;
  return undefined;
}

function extractLocation(text: string): string | undefined {
  const patterns = [
    /\b([A-Z][a-zA-Z .'-]+,\s*[A-Z]{2})\b/,
    /\b([A-Z][a-zA-Z .'-]+,\s*[A-Z][a-zA-Z .'-]+)\b/,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (!match?.[1]) continue;
    const value = match[1].trim();
    if (/university|college|inc\.|llc|corp/i.test(value)) continue;
    if (value.split(/\s+/).length > 6) continue;
    return value;
  }
  return undefined;
}

function extractSkills(text: string): string[] {
  const found: string[] = [];
  for (const skill of SKILL_HINTS) {
    const re = new RegExp(`\\b${skill.replace(".", "\\.").replace("+", "\\+")}\\b`, "i");
    if (re.test(text)) {
      const normalized =
        skill === "NextJS" ? "Next.js" : skill === "Node" ? "Node.js" : skill === "PostgreSQL" ? "Postgres" : skill;
      if (!found.some((s) => s.toLowerCase() === normalized.toLowerCase())) {
        found.push(normalized);
      }
    }
  }
  return found.slice(0, 16);
}

function extractPreferredTitles(text: string): string[] {
  const found: string[] = [];
  for (const title of TITLE_HINTS) {
    const re = new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    if (re.test(text)) {
      const normalized = title.replace("Full-Stack", "Full Stack").replace("Front-End", "Frontend").replace("Back-End", "Backend");
      if (!found.some((t) => t.toLowerCase() === normalized.toLowerCase())) {
        found.push(normalized);
      }
    }
  }
  return found.slice(0, 6);
}

function extractHeadline(text: string, preferredTitles: string[]): string | undefined {
  if (preferredTitles[0]) return preferredTitles[0];
  const lines = firstNonEmptyLines(text, 8);
  for (const line of lines.slice(1, 5)) {
    if (looksLikeName(line)) continue;
    if (/@|https?:\/\//i.test(line)) continue;
    if (line.length > 12 && line.length < 90) return line;
  }
  return undefined;
}

function extractSummary(text: string): string | undefined {
  const summaryMatch = text.match(
    /(?:summary|profile|objective|about)\s*[:\n]+([\s\S]{40,500}?)(?:\n\s*\n|experience|education|skills|projects)/i
  );
  if (summaryMatch?.[1]) {
    return summaryMatch[1].replace(/\s+/g, " ").trim().slice(0, 500);
  }
  const lines = firstNonEmptyLines(text, 20).filter((l) => !looksLikeName(l) && !/@/.test(l));
  const paragraph = lines.slice(1, 4).join(" ").trim();
  if (paragraph.length >= 60) return paragraph.slice(0, 500);
  return undefined;
}

function extractName(text: string, fileName?: string): string | undefined {
  for (const line of firstNonEmptyLines(text, 8)) {
    if (looksLikeName(line)) return line.replace(/\s+/g, " ").trim();
  }

  if (fileName) {
    const base = fileName.replace(/\.[^.]+$/, "");
    const cleaned = base
      .replace(/resume|cv|newgrad|new_grad|final|updated|copy/gi, " ")
      .replace(/[_\-]+/g, " ")
      .replace(/\d+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (looksLikeName(cleaned)) return cleaned;
    // CamelCase filename: ChukwuebukaUmehResume -> Chukwuebuka Umeh
    const spaced = cleaned.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
    if (looksLikeName(spaced)) return spaced;
  }

  return undefined;
}

/** Merge resume-derived fields into an existing profile (resume fields always win). */
export function applyResumeToProfile(
  profile: UserProfile,
  resumeText: string,
  resumeFileName?: string
): UserProfile {
  const email = extractEmail(resumeText);
  const phone = extractPhone(resumeText);
  const linkedIn = extractLinkedIn(resumeText);
  const location = extractLocation(resumeText);
  const skills = extractSkills(resumeText);
  const preferredTitles = extractPreferredTitles(resumeText);
  const fullName = extractName(resumeText, resumeFileName);
  const headline = extractHeadline(resumeText, preferredTitles);
  const summary = extractSummary(resumeText);

  return {
    ...profile,
    fullName: fullName || profile.fullName,
    email: email || profile.email,
    phone: phone || profile.phone,
    location: location || profile.location,
    linkedIn: linkedIn || profile.linkedIn,
    headline: headline || profile.headline,
    summary: summary || profile.summary,
    skills: skills.length ? skills : profile.skills,
    preferredTitles: preferredTitles.length ? preferredTitles : profile.preferredTitles,
    resumeText,
    resumeFileName: resumeFileName || profile.resumeFileName,
    resumeUploadedAt: new Date().toISOString(),
  };
}
