#!/usr/bin/env bun
/** Claude Code hooks for the plugin. PreToolUse: load lazy-senior-developer before the first code
 * edit of a turn. Stop: a turn that edited code ends only after verify_change ran past the last edit. */
import os from "node:os";

type Block = { type?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; is_error?: boolean };
export type Entry = { type?: string; isMeta?: boolean; message?: { content?: string | Block[] } };
type HookOutput = Record<string, unknown> | undefined;

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

const blocks = (entry: Entry): Block[] => (Array.isArray(entry.message?.content) ? entry.message.content : []);
const target = (input: Record<string, unknown> | undefined): unknown => input?.file_path ?? input?.notebook_path;

/** Docs, temp files, and Claude's own config are not code. */
export function isCode(file: unknown): boolean {
  return typeof file === "string" && file !== "" && !file.startsWith(os.tmpdir()) && !/\.(md|txt)$|[\\/]\.claude[\\/]/.test(file);
}

/** Tool calls since the user's last prompt. A refused or failed call changed nothing, so it is left out. */
export function turnCalls(entries: Entry[]): Block[] {
  const all = entries.flatMap(blocks);
  const failed = new Set(all.filter((b) => b.type === "tool_result" && b.is_error).map((b) => b.tool_use_id));
  const start = entries.map((e) => e.type === "user" && !e.isMeta && !blocks(e).some((b) => b.type === "tool_result")).lastIndexOf(true);
  return entries.slice(start + 1).flatMap(blocks).filter((b) => b.type === "tool_use" && !failed.has(b.id));
}

export function decide(event: string, calls: Block[], file?: unknown, stopHookActive = false): HookOutput {
  if (event === "PreToolUse") {
    const loaded = calls.some((c) => c.name === "Skill" && String(c.input?.skill ?? "").endsWith("lazy-senior-developer"));
    if (loaded || !isCode(file)) return undefined;
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Before editing code, load the casper-core:lazy-senior-developer skill with the Skill tool and follow it, then retry this edit.",
      },
    };
  }
  if (event !== "Stop") return undefined;
  const lastIndex = (match: (c: Block) => boolean) => calls.map(match).lastIndexOf(true);
  const edit = lastIndex((c) => EDIT_TOOLS.has(c.name ?? "") && isCode(target(c.input)));
  const verify = lastIndex((c) => (c.name ?? "").endsWith("__verify_change"));
  if (edit < 0 || verify > edit) return undefined;
  // Blocked once already this turn: warn instead of looping.
  if (stopHookActive) return { systemMessage: "casper-core: code was edited this turn but verify_change was not run." };
  return {
    decision: "block",
    reason: "You edited code this turn but have not run casper-core verify_change since the last edit. Follow the casper-core:verify-change skill, report its facts, and do not claim the change works if it refuses. If there is no test command for this change, say so plainly instead.",
  };
}

if (import.meta.main) {
  const input = await Bun.stdin.json();
  const text: string = input.transcript_path ? await Bun.file(input.transcript_path).text().catch(() => "") : "";
  const entries = text.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line) as Entry];
    } catch {
      return [];
    }
  });
  const output = decide(input.hook_event_name, turnCalls(entries), target(input.tool_input), input.stop_hook_active === true);
  if (output) console.log(JSON.stringify(output));
}
