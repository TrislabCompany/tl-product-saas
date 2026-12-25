// Step 0.1.7, Node 26 LTS. Every place that names a Node version names 26 or newer, so that a later
// upgrade does not fail these tests. That the starter builds and tests green on it is proved by CI.
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

/** Every match of the pattern in the files, as "file: what" and the major version it names. */
function versions(files: string[], pattern: RegExp) {
  return files.flatMap((file) =>
    [...read(file).matchAll(pattern)].map((match) => ({ where: `${file}: ${match[0].trim()}`, major: Number(match[1]) })),
  );
}

const older = (found: { where: string; major: number }[]) => found.filter((v) => !(v.major >= 26)).map((v) => v.where);
const workflows = tracked.filter((file) => file.startsWith(".github/workflows/"));

test.describe("@step-0.1.7 Node 26 LTS", () => {
  test("these tests run on Node 26 or newer", () => {
    expect(Number(process.versions.node.split(".")[0])).toBeGreaterThanOrEqual(26);
  });

  test("every image built from Node uses 26 or newer", () => {
    const dockerfiles = tracked.filter((file) => /(^|\/)Dockerfile[^/]*$/.test(file));
    const found = versions(dockerfiles, /^FROM\s+(?:--platform=\S+\s+)?node:(\d*)\S*/gm);

    expect(found.length).toBeGreaterThan(0);
    expect(older(found)).toEqual([]);
  });

  test("every package that names a Node engine asks for 26 or newer", () => {
    const found = tracked
      .filter((file) => /(^|\/)package\.json$/.test(file))
      .flatMap((file) => {
        const engine: string | undefined = JSON.parse(read(file)).engines?.node;
        return engine ? [{ where: `${file}: ${engine}`, major: Number(/\d+/.exec(engine)?.[0]) }] : [];
      });

    expect(found.length).toBeGreaterThan(0);
    expect(older(found)).toEqual([]);
  });

  test("no workflow of this repository sets up an older Node", () => {
    expect(older(versions(workflows, /node-version:\s*["']?(\d+)\S*/g))).toEqual([]);
  });

  test("the shared app workflows are a release that runs on Node 26", () => {
    // app-workflows v0.8.0 is the first release on Node 26.
    const pins = workflows.flatMap((file) =>
      [...read(file).matchAll(/@app-workflows\/v(\d+)\.(\d+)\.\d+\S*/g)].map((match) => ({
        where: `${file}: ${match[0]}`,
        release: Number(match[1]) * 1000 + Number(match[2]),
      })),
    );

    expect(pins.length).toBeGreaterThan(0);
    expect(pins.filter((pin) => pin.release < 8).map((pin) => pin.where)).toEqual([]);
  });
});
