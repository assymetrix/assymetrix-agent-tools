# Releasing

The plugin starts the MCP server with `npx @assymetrix/mcp-server@<version>` from `.mcp.json`, so the
plugin may only name a version that is already on npm.

1. Bump `packages/mcp-server/package.json` and `packages/mcp-server/server.json` (both `version` fields).
2. Build and test: `cd packages/mcp-server && pnpm install && pnpm build && pnpm test`.
3. Publish to npm: `npm publish --access public --auth-type=web` from `packages/mcp-server` (Dean). The
   account's two-factor is a passkey: npm prints a link, Enter opens it, and the passkey approves the
   publish. `pnpm test` fails at this step by design (the plugin still names the old version), so it
   is run before the bump in step 1 or without the manifests test.
4. Check it is live: `npm view @assymetrix/mcp-server version`.
5. Only then, in one commit: set `.mcp.json` to `@assymetrix/mcp-server@<version>` and
   `.claude-plugin/plugin.json` `version` to the same version.
