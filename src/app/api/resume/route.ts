import { NextResponse } from "next/server";
import { connection } from "next/server";
import { updateStore } from "@/lib/store";

export async function POST(request: Request) {
  await connection();

  const form = await request.formData();
  const file = form.get("file");
  const pasted = form.get("text");

  let resumeText = "";
  let resumeFileName: string | undefined;

  if (typeof pasted === "string" && pasted.trim()) {
    resumeText = pasted.trim();
    resumeFileName = "pasted-resume.txt";
  }

  if (file instanceof File && file.size > 0) {
    if (file.size > 2_000_000) {
      return NextResponse.json(
        { error: "Resume file must be under 2MB" },
        { status: 400 }
      );
    }

    resumeFileName = file.name;
    const lower = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());

    if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".markdown")) {
      resumeText = buffer.toString("utf8").trim();
    } else if (lower.endsWith(".pdf") || lower.endsWith(".doc") || lower.endsWith(".docx")) {
      // Binary office/PDF formats: keep a structured text fallback the apply
      // pipeline can still use, plus the original filename for tracking.
      const ascii = buffer
        .toString("utf8")
        .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      resumeText = [
        `Resume file: ${file.name}`,
        `Uploaded: ${new Date().toISOString()}`,
        "",
        "This file was uploaded for JobPilot applications.",
        "For best matching and cover letters, also paste plain-text resume content in Settings.",
        ascii ? `\nExtracted readable text preview:\n${ascii.slice(0, 4000)}` : "",
      ]
        .filter(Boolean)
        .join("\n")
        .trim();
    } else {
      return NextResponse.json(
        { error: "Use .txt, .md, .pdf, .doc, or .docx" },
        { status: 400 }
      );
    }
  }

  if (!resumeText) {
    return NextResponse.json(
      { error: "Provide a resume file or paste resume text" },
      { status: 400 }
    );
  }

  const data = await updateStore((store) => {
    store.profile.resumeText = resumeText;
    store.profile.resumeFileName = resumeFileName;
    store.profile.resumeUploadedAt = new Date().toISOString();
    return store;
  });

  return NextResponse.json({
    profile: data.profile,
    chars: resumeText.length,
  });
}
