import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { VERSION } from "../src/version.js";

const read = (relative: string) =>
  JSON.parse(
    readFileSync(new URL(relative, import.meta.url), "utf8"),
  ) as Record<string, any>;

const pkg = read("../package.json");
const serverJson = read("../server.json");
const plugin = read("../../../.claude-plugin/plugin.json");
const marketplace = read("../../../.claude-plugin/marketplace.json");
const mcpJson = read("../../../.mcp.json");

describe("release manifests agree with each other", () => {
  it("MCP Registry: server.json name equals package.json mcpName (a registry rule)", () => {
    expect(serverJson.name).toBe(pkg.mcpName);
    expect(serverJson.name).toMatch(/^io\.github\.assymetrix\//);
  });

  it("one version everywhere", () => {
    expect(pkg.version).toBe(VERSION);
    expect(serverJson.version).toBe(VERSION);
    expect(serverJson.packages[0].version).toBe(VERSION);
    expect(plugin.version).toBe(VERSION);
    expect(mcpJson.mcpServers.assymetrix.args).toEqual([
      "-y",
      `${pkg.name}@${VERSION}`,
    ]);
  });

  it("server.json points at this npm package over stdio, with the key marked secret", () => {
    const entry = serverJson.packages[0];
    expect(entry.registryType).toBe("npm");
    expect(entry.identifier).toBe(pkg.name);
    expect(entry.transport).toEqual({ type: "stdio" });
    expect(entry.environmentVariables).toEqual([
      expect.objectContaining({ name: "ASSYMETRIX_API_KEY", isSecret: true }),
    ]);
    expect(serverJson.description.length).toBeLessThanOrEqual(100);
  });

  it("the plugin asks for the key as a sensitive option and passes it only as ASSYMETRIX_API_KEY", () => {
    expect(plugin.userConfig.api_key.sensitive).toBe(true);
    expect(mcpJson.mcpServers.assymetrix.env).toEqual({
      ASSYMETRIX_API_KEY: "${user_config.api_key}",
    });
    expect(marketplace.plugins).toEqual([
      expect.objectContaining({ name: plugin.name, source: "./" }),
    ]);
  });

  it("npm ships only the built file, the README and the license, with one bin", () => {
    expect(pkg.files).toEqual(["dist", "README.md", "LICENSE"]);
    expect(pkg.bin).toEqual({ "assymetrix-mcp": "dist/index.js" });
    expect(pkg.license).toBe("MIT");
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      "@modelcontextprotocol/server",
      "zod",
    ]);
  });
});
