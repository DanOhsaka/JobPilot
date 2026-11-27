/**
 * Browser demo: save settings → hard reload → confirm localStorage rehydrate.
 * Writes screenshots to ARTIFACTS_DIR.
 */
import puppeteer from "puppeteer-core";
import path from "path";
import fs from "fs";

const base = process.argv[2] || "http://127.0.0.1:43127";
const artifacts =
  process.env.ARTIFACTS_DIR ||
  "/home/ubuntu/.cursor/projects/agent-repos-tmp-745490895db5f09f/artifacts";
fs.mkdirSync(artifacts, { recursive: true });

const chrome = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";

async function shot(page, name) {
  const file = path.join(artifacts, name);
  await page.screenshot({ path: file, fullPage: true });
  console.log("screenshot", file);
  return file;
}

async function clickTab(page, label) {
  await page.evaluate((lab) => {
    const buttons = [...document.querySelectorAll("button")];
    const btn = buttons.find((b) => (b.textContent || "").toLowerCase().includes(lab));
    if (btn) btn.click();
  }, label.toLowerCase());
  await new Promise((r) => setTimeout(r, 400));
}

async function fillLabeledInput(page, labelText, value) {
  const ok = await page.evaluate(
    ({ labelText, value }) => {
      const labels = [...document.querySelectorAll("label")];
      const label = labels.find((l) => (l.textContent || "").trim() === labelText);
      if (!label) return false;
      const root = label.parentElement;
      const input = root?.querySelector("input, textarea");
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      const tsetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      const set = input.tagName === "TEXTAREA" ? tsetter : setter;
      set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    { labelText, value }
  );
  if (!ok) throw new Error(`Could not fill label: ${labelText}`);
}

async function readLabeledInput(page, labelText) {
  return page.evaluate((labelText) => {
    const labels = [...document.querySelectorAll("label")];
    const label = labels.find((l) => (l.textContent || "").trim() === labelText);
    const input = label?.parentElement?.querySelector("input, textarea");
    return input?.value ?? null;
  }, labelText);
}

async function clickSave(page) {
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const btn = buttons.find((b) => /Save profile/i.test(b.textContent || ""));
    if (btn && !btn.disabled) btn.click();
  });
}

async function main() {
  await fetch(`${base}/api/reset`, { method: "POST" });

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: false,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      `--display=${process.env.DISPLAY || ":1"}`,
    ],
  });

  const page = await browser.newPage();
  await page.goto(base, { waitUntil: "networkidle2", timeout: 60000 });
  await page.waitForFunction(() => document.body.innerText.includes("Settings"), {
    timeout: 30000,
  });

  await clickTab(page, "settings");
  await page.waitForFunction(() => document.body.innerText.includes("Candidate profile"), {
    timeout: 15000,
  });
  await shot(page, "before_save_seed_alex.png");

  await fillLabeledInput(page, "Full name", "Dana Okonkwo");
  await fillLabeledInput(page, "Email", "dana@example.com");
  await fillLabeledInput(page, "Gmail address", "dana@gmail.com");
  await fillLabeledInput(page, "Gmail app password", "abcd-efgh-ijkl-mnop");

  // Scroll to profile save and click both save buttons if needed
  await clickSave(page);
  await new Promise((r) => setTimeout(r, 400));
  // Also click the bottom one by scrolling
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await clickSave(page);

  await page.waitForFunction(
    () => {
      const raw = localStorage.getItem("applypilot:app-data:v1") || "";
      return raw.includes("Dana Okonkwo");
    },
    { timeout: 20000 }
  );
  await new Promise((r) => setTimeout(r, 600));
  await shot(page, "after_save_dana.png");
  console.log("localStorage cached Dana Okonkwo");

  // Simulate serverless cold start
  await fetch(`${base}/api/reset`, { method: "POST" });
  const server = await (await fetch(`${base}/api/state`)).json();
  console.log("server after cold-sim:", server.profile.fullName);

  await page.reload({ waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 2500));

  await clickTab(page, "settings");
  await page.waitForFunction(() => document.body.innerText.includes("Candidate profile"), {
    timeout: 15000,
  });
  await new Promise((r) => setTimeout(r, 1500));
  await shot(page, "after_hard_refresh_persisted.png");

  const nameValue = await readLabeledInput(page, "Full name");
  const emailValue = await readLabeledInput(page, "Email");
  console.log("UI after hard refresh:", nameValue, emailValue);

  if (nameValue !== "Dana Okonkwo" || emailValue !== "dana@example.com") {
    throw new Error(`Persistence failed: got ${nameValue} / ${emailValue}`);
  }

  const serverAfter = await (await fetch(`${base}/api/state`)).json();
  console.log(
    "server after rehydrate:",
    serverAfter.profile.fullName,
    serverAfter.settings.gmailUser
  );
  if (serverAfter.profile.fullName !== "Dana Okonkwo") {
    throw new Error("Server was not rehydrated from localStorage");
  }

  console.log("PASS browser hard-refresh persistence");
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
