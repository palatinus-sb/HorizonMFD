import { transformAsync } from "@babel/core";
import { expect, it } from "vitest";

const sources = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.*"], { query: "?raw", import: "default", eager: true });

interface CompilerEvent {
  kind: string;
  detail?: { reason?: string; options?: { reason?: string } };
  data?: unknown;
}

// The code has no useCallback, useMemo or memo because the React Compiler does that. A component or hook it
// can't handle is left as it is, without an error: the build passes and the page renders more. It happens
// with Babel 8, for one (every component with a default value in its props).
it("the React Compiler skips no component or hook", async () => {
  let compiled = 0;
  const skipped: string[] = [];
  await Promise.all(
    Object.entries(sources).map(([file, code]) =>
      transformAsync(code, {
        filename: file.slice(2),
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ["typescript", "jsx"] },
        plugins: [
          [
            "babel-plugin-react-compiler",
            {
              logger: {
                logEvent(_: unknown, event: CompilerEvent) {
                  if (event.kind === "CompileSuccess") compiled++;
                  else if (/Error|Skip/.test(event.kind)) skipped.push(`${file}: ${event.detail?.reason ?? event.detail?.options?.reason ?? JSON.stringify(event.data)}`);
                },
              },
            },
          ],
        ],
      }),
    ),
  );
  expect(skipped).toEqual([]);
  expect(compiled).toBeGreaterThan(150);
}, 60_000);
