// Public MCP discovery document served at /.well-known/mcp.json.
//
// Directories such as mcpub.dev probe this conventional path before they
// will list a remote server. The body intentionally mirrors the Official
// MCP Registry manifest in server.json, with the website and remote URL
// derived from the serving origin so previews/local deployments do not
// advertise the production endpoint by accident. It contains no secrets
// and does not expose the OAuth-gated founder MCP at /mcp.

import { PUBLIC_MCP_PATH, PUBLIC_MCP_SERVER_INFO } from './public.js';

export const MCP_DISCOVERY_PATH = '/.well-known/mcp.json';

export function mcpDiscoveryDocument(origin) {
  const base = String(origin || '').replace(/\/+$/, '');
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    description: 'Free CSV QA + email/domain verify previews; x402 paid tiers for agents.',
    icons: [
      {
        src: 'https://raw.githubusercontent.com/hosamhosaam5-ops/atlas-worker/main/assets/icon.svg',
        mimeType: 'image/svg+xml',
        sizes: ['any'],
      },
    ],
    name: PUBLIC_MCP_SERVER_INFO.name,
    remotes: [
      {
        type: 'streamable-http',
        url: base + PUBLIC_MCP_PATH,
      },
    ],
    repository: {
      source: 'github',
      url: 'https://github.com/hosamhosaam5-ops/atlas-worker',
    },
    title: PUBLIC_MCP_SERVER_INFO.title,
    version: PUBLIC_MCP_SERVER_INFO.version,
    websiteUrl: base,
  };
}
