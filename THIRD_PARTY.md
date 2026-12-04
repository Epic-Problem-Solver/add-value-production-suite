# Third-party notices

Add Value Production Suite is AGPL-3.0-or-later. Direct dependencies are listed below. `npm run check:licenses` scans every installed package and fails the build when a licence is outside the allowlist: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, OFL-1.1, GPL-3.0, AGPL-3.0.

No source files are copied yet. Fonts are not bundled yet. The Go launcher is not built yet. When those land, this file records the source URL, commit, licence, and copyright line.

| Package | Version | Licence |
|---|---|---|
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| vite | 7.3.8 | MIT |
| @vitejs/plugin-react | 5.2.0 | MIT |
| typescript | 5.9.3 | Apache-2.0 |
| eslint | 9.39.5 | MIT |
| @eslint/js | 9.39.5 | MIT |
| typescript-eslint | 8.74.0 | MIT |
| eslint-plugin-react-hooks | 7.1.1 | MIT |
| eslint-plugin-react-refresh | 0.4.26 | MIT |
| vitest | 4.1.12 | MIT |
| @playwright/test | 1.65.2 | Apache-2.0 |
| @axe-core/playwright | 4.14.1 | MPL-2.0 |
| @types/node | 24.19.4 | MIT |
| @types/react | 19.3.3 | MIT |
| @types/react-dom | 19.3.0 | MIT |

`@axe-core/playwright` is MPL-2.0. The spec requires it for the accessibility checks. MPL-2.0 section 3.3 allows the rest of this project to stay under AGPL-3.0, so `check:licenses` allows that one licence in addition to the list in the build prompt. It does not allow other licences.

The checker reads the direct `dependencies` and `devDependencies`. A GPL-2.0-only test dependency fails it.
