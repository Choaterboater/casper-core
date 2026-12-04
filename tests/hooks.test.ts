import { expect, test } from "bun:test";
import path from "node:path";
import { decide, turnCalls, type Entry } from "../src/hooks";

const CODE = "/work/src/sum.js";
const prompt: Entry = { type: "user", message: { content: "fix the sum" } };
const call = (id: string, name: string, input: Record<string, unknown>): Entry => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, isError = false): Entry => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError }] } });
const edit = (id: string, file = CODE) => [call(id, "Edit", { file_path: file }), result(id)];
const skill = [call("s", "Skill", { skill: "casper-core:lazy-senior-developer" }), result("s")];
const verify = [call("v", "mcp__plugin_casper-core_casper-core__verify_change", { command: "bun test" }), result("v")];

const preEdit = (entries: Entry[], file = CODE) => decide("PreToolUse", turnCalls(entries), file);
const stop = (entries: Entry[], active = false) => decide("Stop", turnCalls(entries), undefined, active);

test("a code edit is refused until lazy-senior-developer is loaded this turn", () => {
  expect(preEdit([prompt])).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  expect(preEdit([prompt, ...skill])).toBeUndefined();
  expect(preEdit([prompt, ...skill, prompt])).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  expect(preEdit([prompt], "/work/README.md")).toBeUndefined();
});

test("a turn that edited code cannot end until verify_change runs after the last edit", () => {
  expect(stop([prompt, ...edit("e1")])).toMatchObject({ decision: "block" });
  expect(stop([prompt, ...edit("e1"), ...verify])).toBeUndefined();
  expect(stop([prompt, ...edit("e1"), ...verify, ...edit("e2")])).toMatchObject({ decision: "block" });
});

test("stop asks nothing when no code changed", () => {
  expect(stop([prompt])).toBeUndefined();
  expect(stop([prompt, ...edit("e1", "/work/docs/WHY.md")])).toBeUndefined();
  expect(stop([prompt, call("e1", "Edit", { file_path: CODE }), result("e1", true)])).toBeUndefined();
  expect(stop([prompt, ...edit("e1"), prompt])).toBeUndefined();
});

test("a second stop in the same turn warns instead of looping", () => {
  expect(stop([prompt, ...edit("e1")], true)).toEqual({ systemMessage: expect.stringContaining("verify_change") });
});

test("the hook script reads the transcript Claude Code passes it", async () => {
  const transcript = path.join(import.meta.dir, "..", ".scratch", "hooks-transcript.jsonl");
  await Bun.write(transcript, [prompt, ...edit("e1")].map((e) => JSON.stringify(e)).join("\n"));
  const child = Bun.spawn([process.execPath, path.join(import.meta.dir, "..", "src", "hooks.ts")], {
    stdin: new Blob([JSON.stringify({ hook_event_name: "Stop", transcript_path: transcript, stop_hook_active: false })]),
    stdout: "pipe",
  });
  const output = await new Response(child.stdout).text();
  expect(await child.exited).toBe(0);
  expect(JSON.parse(output)).toMatchObject({ decision: "block" });
});
