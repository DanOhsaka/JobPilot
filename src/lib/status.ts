import type { ApplicationStatus } from "./types";

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  queued: "Queued",
  searching: "Opening listing",
  applying: "Filling form",
  submitted: "Submitted",
  awaiting_response: "Awaiting reply",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  needs_attention: "Needs attention",
  failed: "Failed",
};

export const STATUS_TONES: Record<ApplicationStatus, string> = {
  queued: "bg-slate-100 text-slate-700",
  searching: "bg-sky-100 text-sky-800",
  applying: "bg-amber-100 text-amber-900",
  submitted: "bg-emerald-100 text-emerald-800",
  awaiting_response: "bg-teal-100 text-teal-900",
  interview: "bg-cyan-100 text-cyan-900",
  offer: "bg-lime-100 text-lime-900",
  rejected: "bg-rose-100 text-rose-800",
  needs_attention: "bg-orange-100 text-orange-900",
  failed: "bg-red-100 text-red-800",
};
