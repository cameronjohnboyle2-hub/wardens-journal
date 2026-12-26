import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  poweredByHeader:false, devIndicators:false, agentRules:false,
  experimental:{agentUpgrade:false}, logging:{incomingRequests:false},
  async headers() {
    return [{source:"/:path*",headers:[
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"Referrer-Policy",value:"no-referrer"},
      {key:"X-Frame-Options",value:"DENY"},
      {key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"},
      {key:"X-Robots-Tag",value:"noindex, nofollow"},
    ]}];
  },
};
export default nextConfig;
