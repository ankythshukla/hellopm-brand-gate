/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingIncludes: {
    "/api/analyze": ["./skill/**/*"],
    "/api/revise": ["./skill/**/*"],
  },
  serverExternalPackages: ["mammoth"],
};

export default nextConfig;
