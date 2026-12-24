/// <reference types="bun" />
import { mock } from "bun:test";
// @ts-ignore -- the browser build has no types of its own
import * as solid from "solid-js/dist/solid.js";

/**
 * Bun resolves solid-js to its server build, where nothing is reactive.
 * Import this first in a test that needs reactivity, then import the code
 * under test with `await import`. Kept in one place: two test files each
 * replacing the module make Bun hang.
 */
mock.module("solid-js", () => solid);

// @ts-ignore -- same here
const store = await import("solid-js/store/dist/store.js");
mock.module("solid-js/store", () => store);

// Run from the repository's root, Bun does not see this app's JSX settings
// and asks for React's. Tests render nothing: the import only has to work.
mock.module("react/jsx-dev-runtime", () => ({ jsxDEV: () => undefined }));
