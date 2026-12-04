// Smoke test: start the bridge over stdio and ask for its tools.
// Without A4M_API_KEY the hosted server must refuse with a clean 401 message.
// With a key it lists the tools (free call, no tokens are spent).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("../bin/animate4me-mcp.js", import.meta.url).pathname],
  env: { ...process.env },
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);
console.log("initialize OK:", JSON.stringify(client.getServerVersion()));
const hasKey = Boolean(process.env.A4M_API_KEY || process.env.A4M_KEY);
let code = 0;
try {
  const { tools } = await client.listTools();
  console.log("tools:", tools.map((t) => t.name).join(", "));
  if (!hasKey) { console.log("FAIL: expected a 401 without a key"); code = 1; }
} catch (err) {
  console.log("tools/list error:", err.code, err.message);
  if (hasKey || !/401/.test(err.message)) code = 1;
}
const res = await client.callTool({ name: "get_account", arguments: {} });
console.log("get_account:", res.isError ? "isError" : "ok", JSON.stringify(res.content).slice(0, 400));
await client.close();
console.log(code ? "SMOKE FAIL" : "SMOKE PASS");
process.exit(code);
