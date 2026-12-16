# ATLAS — remote MCP install

ATLAS is a hosted, remote MCP server (streamable HTTP, no auth for the free tools). There is nothing to install locally and no API key.

Add this to your MCP client configuration (Cline, Claude, Cursor, VS Code):

```json
{
  "mcpServers": {
    "atlas": {
      "type": "streamable-http",
      "url": "https://atlas-worker.hosamhosaam5.workers.dev/mcp/public"
    }
  }
}
```

Tools: atlas_catalog (products/pricing), atlas_preview_qa (free CSV pre-import QA preview, up to 100 rows), atlas_verify_preview (free email/domain verification preview), plus x402 payment-instruction tools for the paid tiers (USDC on Base; MCP itself never charges or settles).

Official MCP Registry: io.github.hosamhosaam5-ops/atlas. Docs: https://atlas-worker.hosamhosaam5.workers.dev/llms.txt
