import { NextResponse } from "next/server";

const profile = {
  ucp: {
    version: "2026-08-25",
    services: {
      "dev.ucp.shopping": [
        {
          version: "2026-08-25",
          spec: "https://ucp.dev/2026-08-25/specification/overview/",
          transport: "mcp",
          schema: "https://ucp.dev/2026-08-25/services/shopping/mcp.openrpc.json"
        }
      ]
    },
    capabilities: {
      "dev.ucp.shopping.catalog.search": [
        { version: "2026-08-25" }
      ],
      "dev.ucp.shopping.catalog.lookup": [
        { version: "2026-08-25" }
      ]
    },
    payment_handlers: {}
  }
};

export async function GET() {
  return NextResponse.json(profile, {
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=300"
    }
  });
}
