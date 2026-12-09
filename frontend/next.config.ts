import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  devIndicators: false,
  skipTrailingSlashRedirect: true,
  trailingSlash: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "@base-ui/react"],
  },
  ...(process.env.NODE_ENV !== "development" ? { output: "export" } : {}),
  ...(process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_API_TARGET
    ? {
        async rewrites() {
          return [
            { source: "/api/:path*", destination: `${process.env.NEXT_PUBLIC_API_TARGET}/api/:path*` },
            { source: "/healthz", destination: `${process.env.NEXT_PUBLIC_API_TARGET}/healthz` },
          ]
        },
      }
    : {}),
}

export default nextConfig
