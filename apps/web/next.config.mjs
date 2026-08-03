import withSerwistInit from "@serwist/next";
import fs from "fs";
import path from "path";

try {
  const fileToDelete = path.join(process.cwd(), "public", "icon.svg");
  if (fs.existsSync(fileToDelete)) {
    fs.unlinkSync(fileToDelete);
    console.log("Deleted conflicting public/icon.svg");
  }
} catch (e) {
  // ignore
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Without this, Next walks up from cwd looking for a lockfile to infer the
  // monorepo root and can lock onto an unrelated one further up the disk
  // (e.g. a stray D:\Goqii-Scan\package-lock.json outside this repo),
  // tracing/watching a much larger tree than this monorepo on every build —
  // pin it explicitly instead of relying on inference.
  outputFileTracingRoot: path.join(process.cwd(), "../.."),
  transpilePackages: ["@gooqi/shared"],
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
});

export default withSerwist(nextConfig);
