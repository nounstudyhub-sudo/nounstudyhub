import dns from "node:dns";
import type { NextConfig } from "next";

dns.setDefaultResultOrder("ipv4first");

const nextConfig: NextConfig = {};

export default nextConfig;
