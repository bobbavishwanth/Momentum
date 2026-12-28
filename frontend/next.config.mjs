/** @type {import('next').NextConfig} */
const nextConfig = {
  // Use the in-process TypeScript checker when child-process pipes are unavailable.
  ...(process.env.MOMENTUM_WORKER_THREADS === "1" ? { experimental: { useTypeScriptCli: false, workerThreads: true } } : {}),
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" }
    ] }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: (process.env.API_URL || "http://127.0.0.1:8000") + "/api/:path*" }];
  }
};
export default nextConfig;
