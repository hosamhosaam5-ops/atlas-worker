// Global Env shape for modules that reference the bare `Env` type
// (src/mcp/access-handler.ts). src/index.ts declares its own fuller local
// Env interface; keep the Access/OAuth fields here in sync with it.
interface Env {
  OAUTH_KV: KVNamespace;
  ACCESS_CLIENT_ID: string;
  ACCESS_CLIENT_SECRET: string;
  ACCESS_TOKEN_URL: string;
  ACCESS_AUTHORIZATION_URL: string;
  ACCESS_JWKS_URL: string;
}
