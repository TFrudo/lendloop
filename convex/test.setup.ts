/// <reference types="vite/client" />
// All Convex modules, for convexTest(schema, modules). Test files themselves are excluded.
export const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
