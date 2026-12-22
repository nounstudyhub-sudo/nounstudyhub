import dns from "node:dns";
import type { NextConfig } from "next";

dns.setDefaultResultOrder("ipv4first");

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfjs-dist"],
};

export default nextConfig;
