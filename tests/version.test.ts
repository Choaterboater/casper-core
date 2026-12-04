import { expect, test } from "bun:test";
import plugin from "../.claude-plugin/plugin.json";
import pkg from "../package.json";
import { VERSION } from "../src/index";

test("VERSION matches package.json", () => {
  expect(VERSION).toBe(pkg.version);
});

test("the Claude plugin version matches package.json", () => {
  expect(plugin.version).toBe(pkg.version);
});
