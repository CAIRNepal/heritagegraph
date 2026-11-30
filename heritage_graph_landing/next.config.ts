import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  // Keep tracing inside this app (repo root has other lockfiles)
  outputFileTracingRoot: path.join(__dirname),
};

export default nextConfig;
