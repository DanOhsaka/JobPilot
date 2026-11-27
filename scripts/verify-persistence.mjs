/**
 * Simulates: save settings → serverless cold start (clear memory) →
 * browser still has localStorage → rehydrate via PUT /api/state.
 *
 * Usage: node scripts/verify-persistence.mjs [baseUrl]
 */
const base = process.argv[2] || "http://127.0.0.1:43127";

async function getState() {
  const res = await fetch(`${base}/api/state`, { cache: "no-store" });
  if (!res.ok) throw new Error(`GET state ${res.status}`);
  return res.json();
}

async function saveSettings(payload) {
  const res = await fetch(`${base}/api/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`PUT settings ${res.status}`);
  return res.json();
}

async function putState(data) {
  const res = await fetch(`${base}/api/state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`PUT state ${res.status}`);
  return res.json();
}

async function reset() {
  await fetch(`${base}/api/reset`, { method: "POST" });
}

function isSeed(data) {
  return (
    data.profile?.fullName === "Alex Rivera" &&
    data.profile?.email === "alex.rivera@example.com" &&
    !(Date.parse(data.savedAt || "") > 0)
  );
}

async function main() {
  console.log("Base:", base);
  await reset();

  const before = await getState();
  console.log("After reset:", before.profile.fullName, before.profile.email, "savedAt=", before.savedAt);

  const saved = await saveSettings({
    profile: {
      fullName: "Dana Okonkwo",
      email: "dana@example.com",
      phone: "555-0100",
      headline: "New grad SWE",
      resumeText: "Dana Okonkwo\nNew grad software engineer resume body",
      resumeFileName: "dana-resume.txt",
      resumeUploadedAt: new Date().toISOString(),
    },
    settings: {
      gmailUser: "dana@gmail.com",
      gmailAppPassword: "abcd-efgh-ijkl-mnop",
      continuousEnabled: true,
      demoMode: false,
    },
  });
  console.log("Saved:", saved.profile.fullName, saved.settings.gmailUser);

  const afterSave = await getState();
  if (afterSave.profile.fullName !== "Dana Okonkwo") {
    throw new Error("Save did not stick in hot memory");
  }

  // Simulate browser localStorage snapshot taken after save.
  const localCache = structuredClone(afterSave);
  delete localCache._persistence;

  // Simulate Vercel cold start: wipe in-process memory via reset-to-seed
  // without clearing our "localStorage" variable.
  // Directly hitting a fresh ensureStore: we call reset which writes seed,
  // then clear by reading — then we overwrite server memory by... we need
  // to clear memory without going through writeStore of user data.
  // Closest: POST reset (seed), which mimics cold start returning seed.
  await reset();
  const cold = await getState();
  console.log(
    "After simulated cold start:",
    cold.profile.fullName,
    "seedLike=",
    isSeed(cold) || cold.profile.fullName === "Alex Rivera"
  );

  if (cold.profile.fullName !== "Alex Rivera") {
    throw new Error("Expected seed after cold-start simulation");
  }

  // Browser rehydrates from localStorage
  const restored = await putState(localCache);
  console.log("After rehydrate:", restored.profile.fullName, restored.settings.gmailUser);

  const finalState = await getState();
  const ok =
    finalState.profile.fullName === "Dana Okonkwo" &&
    finalState.profile.email === "dana@example.com" &&
    finalState.settings.gmailUser === "dana@gmail.com" &&
    finalState.settings.continuousEnabled === true &&
    Boolean(finalState.profile.resumeText?.includes("Dana Okonkwo"));

  if (!ok) {
    console.error("FAIL final state", {
      name: finalState.profile.fullName,
      email: finalState.profile.email,
      gmail: finalState.settings.gmailUser,
      continuous: finalState.settings.continuousEnabled,
      resume: finalState.profile.resumeText?.slice(0, 40),
    });
    process.exit(1);
  }

  console.log("PASS: settings/profile/Gmail/resume survived cold-start via localStorage rehydrate");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
