#!/usr/bin/env node
// animate4me-mcp: a local (stdio) MCP server that forwards every tool to the
// hosted Animate4Me MCP server (https://animate4me.com/mcp) with your API key.
//
// Use it with MCP clients that only start local servers, or when you prefer to keep
// the key in an environment variable instead of a config file.
//
// Environment:
//   A4M_API_KEY   your Animate4Me API key (a4m_...). A4M_KEY is accepted too.
//   A4M_MCP_URL   optional, default https://animate4me.com/mcp
//
// MIT License. https://github.com/axiosdevs/animate4me-mcp

import { readFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const VERSION = pkg.version;
const REMOTE_URL = process.env.A4M_MCP_URL || "https://animate4me.com/mcp";
const API_KEY = (process.env.A4M_API_KEY || process.env.A4M_KEY || "").trim();
const KEYS_PAGE = "https://animate4me.com/account.html#apiKeys";

// JSON-RPC error code the hosted server uses for a refused key.
const AUTH_ERROR = -32001;

function authError(err) {
  const e = new Error(authMessage(err));
  e.code = AUTH_ERROR;
  return e;
}

const log = (...args) => console.error("[animate4me-mcp]", ...args);

function isAuthError(err) {
  const text = String(err && (err.message || err));
  return (
    (err && (err.code === 401 || err.code === 403 || err.code === AUTH_ERROR)) ||
    /\b401\b|unauthori[sz]ed|invalid api key|missing or invalid/i.test(text)
  );
}

function authMessage(err) {
  const base = API_KEY
    ? "Animate4Me refused the API key in A4M_API_KEY (401 unauthorized). Check that the key is active and that the account is on the Studio or Pro plan."
    : "No API key: set the environment variable A4M_API_KEY to an Animate4Me API key (401 unauthorized).";
  return `${base} Keys are made in My account > API keys: ${KEYS_PAGE} (API and MCP access are part of the Studio and Pro plans).${
    err ? ` Server said: ${String(err.message || err).slice(0, 300)}` : ""
  }`;
}

let remote = null; // { client, transport }

async function connectRemote() {
  if (remote) return remote.client;
  const headers = { "User-Agent": `animate4me-mcp/${VERSION}` };
  if (API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  const transport = new StreamableHTTPClientTransport(new URL(REMOTE_URL), {
    requestInit: { headers },
  });
  const client = new Client({ name: "animate4me-mcp", version: VERSION }, { capabilities: {} });
  try {
    await client.connect(transport);
  } catch (err) {
    try {
      await transport.close();
    } catch {}
    throw err;
  }
  remote = { client, transport };
  return client;
}

async function resetRemote() {
  const r = remote;
  remote = null;
  if (r) {
    try {
      await r.client.close();
    } catch {}
  }
}

// Run fn(client); on a dropped or expired session reconnect once and retry.
async function withRemote(fn) {
  try {
    return await fn(await connectRemote());
  } catch (err) {
    if (isAuthError(err)) {
      await resetRemote();
      throw authError(err);
    }
    if (err instanceof McpError && err.code !== -32000) throw err;
    log("remote call failed, reconnecting once:", String(err && (err.message || err)));
    await resetRemote();
    try {
      return await fn(await connectRemote());
    } catch (err2) {
      if (isAuthError(err2)) throw authError(err2);
      throw err2;
    }
  }
}

const server = new Server(
  { name: "animate4me", version: VERSION },
  {
    capabilities: { tools: { listChanged: false } },
    instructions:
      "Animate4Me turns a picture into a ready Spine 4.2 animation (skeleton.json + atlas + PNG pages in a ZIP). " +
      "Tools: get_account, list_options, create_upload, create_job, get_job, edit_job, split_job. " +
      "create_job, edit_job and split_job spend tokens: tell the user the price and ask before calling them.",
  }
);

server.setRequestHandler(ListToolsRequestSchema, async (request) =>
  withRemote((client) => client.listTools(request.params))
);

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    return await withRemote((client) => client.callTool(request.params));
  } catch (err) {
    if (err && err.code === AUTH_ERROR) {
      return { isError: true, content: [{ type: "text", text: err.message }] };
    }
    throw err;
  }
});

async function main() {
  if (!API_KEY) log(`A4M_API_KEY is not set; every tool call will be refused with 401. Get a key: ${KEYS_PAGE}`);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log(`ready (stdio) -> ${REMOTE_URL}`);
  const shutdown = async () => {
    await resetRemote();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);
}

main().catch((err) => {
  log("fatal:", err);
  process.exit(1);
});
