import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  trailingSlash: true,
  turbopack: {
    root: __dirname,
  },
  async redirects() {
    return [
      // Old site URLs — kept from the pre-Vercel _redirects file
      {
        source: "/bens-big-beautiful-cookbook/:path*",
        destination: "/categories/cookbook/",
        permanent: true,
      },
      {
        source: "/chicken-sandwiches/:path*",
        destination: "/categories/cookbook/",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
