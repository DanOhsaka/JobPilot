import { NextResponse } from "next/server";
import { connection } from "next/server";
import { applyResumeToProfile } from "@/lib/resume/parse-profile";
import { updateStore } from "@/lib/store";

async function extractPdfText(buffer: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  const joined = Array.isArray(text) ? text.join("\n") : String(text ?? "");
  return joined.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer });
  return (result.value || "").replace(/\n{3,}/g, "\n\n").trim();
}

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
    if (file.size > 5_000_000) {
      return NextResponse.json(
        { error: "Resume file must be under 5MB" },
        { status: 400 }
      );
    }

    resumeFileName = file.name;
    const lower = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());

    try {
      if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".markdown")) {
        resumeText = buffer.toString("utf8").trim();
      } else if (lower.endsWith(".pdf")) {
        resumeText = await extractPdfText(buffer);
        if (!resumeText) {
          return NextResponse.json(
            {
              error:
                "Couldn’t read text from that PDF (it may be image-only/scanned). Paste the resume text, or upload a text version.",
            },
            { status: 422 }
          );
        }
      } else if (lower.endsWith(".docx")) {
        resumeText = await extractDocxText(buffer);
        if (!resumeText) {
          return NextResponse.json(
            { error: "Couldn’t read text from that Word file. Paste the resume text instead." },
            { status: 422 }
          );
        }
      } else if (lower.endsWith(".doc")) {
        return NextResponse.json(
          {
            error:
              "Old .doc format isn’t supported. Save as .docx or .pdf, or paste the text.",
          },
          { status: 400 }
        );
      } else {
        return NextResponse.json(
          { error: "Use .txt, .md, .pdf, or .docx" },
          { status: 400 }
        );
      }
    } catch (error) {
      console.error("Resume parse failed", error);
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? `Couldn’t parse resume: ${error.message}`
              : "Couldn’t parse that resume file",
        },
        { status: 422 }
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
    store.profile = applyResumeToProfile(store.profile, resumeText, resumeFileName);
    return store;
  });

  return NextResponse.json({
    profile: data.profile,
    chars: resumeText.length,
    filledFromResume: {
      fullName: data.profile.fullName,
      email: data.profile.email,
      phone: data.profile.phone,
      location: data.profile.location,
      headline: data.profile.headline,
      skills: data.profile.skills,
      preferredTitles: data.profile.preferredTitles,
    },
  });
}
