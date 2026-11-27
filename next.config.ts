import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dashboard + JSON file/API state must run on the server each request.
  // cacheComponents prerendered /api/state as static and broke Vercel.
  cacheComponents: false,
  serverExternalPackages: ["unpdf", "mammoth", "imapflow", "mailparser", "nodemailer"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
