import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connect, findAdb } from "../src/adb.ts";

/** An Android SDK whose adb is this shell script. */
function sdk(script: string): string {
  const folder = mkdtempSync(join(tmpdir(), "emufleet-sdk-"));
  mkdirSync(join(folder, "platform-tools"));
  const adb = join(folder, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  writeFileSync(adb, `#!/bin/sh\ncd "$(dirname "$0")"\n${script}\n`);
  chmodSync(adb, 0o755);
  return folder;
}

test("adb comes from the SDK that the driver uses", () => {
  const folder = sdk("");
  assert.equal(findAdb({ ANDROID_HOME: folder }), join(folder, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb"));
  assert.throws(() => findAdb({}), /ANDROID_HOME is not set/);
  assert.throws(() => findAdb({ ANDROID_HOME: "/nowhere" }), /There is no adb in \/nowhere/);
});

test("a second try finds the adb server that another session has started", { skip: process.platform === "win32" }, async () => {
  const adb = findAdb({ ANDROID_HOME: sdk('echo "$@" >> calls; [ "$(wc -l < calls)" -gt 1 ] || exit 1; echo "connected to $4"') });
  await connect(adb, "127.0.0.1:47500", 5040);
  assert.equal(readFileSync(join(adb, "../calls"), "utf8"), "-P 5040 connect 127.0.0.1:47500\n".repeat(2));
});

test("an address that refuses is an error with the words of adb", { skip: process.platform === "win32" }, async () => {
  const adb = findAdb({ ANDROID_HOME: sdk('echo "failed to connect to $4"') });
  await assert.rejects(connect(adb, "127.0.0.1:1", 5037), /adb could not connect to 127.0.0.1:1: failed to connect/);
});
