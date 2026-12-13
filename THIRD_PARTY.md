# Third-party notices

Add Value Production Suite is AGPL-3.0-or-later. Direct dependencies are listed below. `npm run check:licenses` scans every installed package and fails the build when a licence is outside the allowlist: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, OFL-1.1, GPL-3.0, AGPL-3.0.

The desktop launcher (`launcher/`) is written in Go and links only the Go standard library (BSD-3-Clause, Copyright (c) 2009 The Go Authors; see the Go licence notice below). Copied and adapted source is listed here with its URL, commit, licence, and copyright line.

| File in this repo | Source | Commit | Licence | Copyright |
|---|---|---|---|---|
| `src/import/fountain.ts` | [piersdeseilligny/betterfountain](https://github.com/piersdeseilligny/betterfountain) `src/afterwriting-parser.ts` (`parse`, `regex`, `lexer`) and `src/token.ts` | `4f109ec1575c6ceb508a82310969f256cb41a0f7` | MIT | (c) 2018 Piers Deseilligny |
| `src/numbering/insert.ts` | [piersdeseilligny/betterfountain](https://github.com/piersdeseilligny/betterfountain) `src/scenenumbering.ts` (letter series; displayed as `12A`) | `4f109ec1575c6ceb508a82310969f256cb41a0f7` | MIT | (c) 2018 Piers Deseilligny |
| `src/paginate/liner.ts` | [piersdeseilligny/betterfountain](https://github.com/piersdeseilligny/betterfountain) `src/pdf/liner.ts` (`split_text`, page breaks) | `4f109ec1575c6ceb508a82310969f256cb41a0f7` | MIT | (c) 2018 Piers Deseilligny |
| `src/paginate/profiles.ts` | [ifrost/afterwriting-labs](https://github.com/ifrost/afterwriting-labs) `js/utils/print-profiles.js` (Letter and A4 line widths) | `9ce868c8d047eccfab6d88333af1ed3148569687` | MIT | (c) 2015-2020 Piotr Jamróz |
| `src/import/fdx.ts` | [wildwinter/screenplay-tools](https://github.com/wildwinter/screenplay-tools) `javascript/src/fdx/parser.js` (`FDXParser` paragraph types) | `e3659406de7ab293b17125e065ed8b4f9af74203` | MIT | (c) 2024 Ian Thomas |
| `src/import/pdf.ts` | [nachobust/FilmOrganizer](https://github.com/nachobust/FilmOrganizer) `src/pdf-import.ts` (`parsePDF`, `parasFromLayout`) | `f3e4252ad03a78aeff54aa1dc09f9ffd2d882107` | MIT | (c) 2026 nachobust |
| `src/estimate/dictionary.ts` | [nachobust/FilmOrganizer](https://github.com/nachobust/FilmOrganizer) `src/rules-dictionary.ts` (`CATEGORY_TERMS`, `RISK_TERMS`, `CAPS_STOPWORDS`, `NAME_TITLES`) | `f3e4252ad03a78aeff54aa1dc09f9ffd2d882107` | MIT | (c) 2026 nachobust |
| `src/estimate/estimate.ts` | [nachobust/FilmOrganizer](https://github.com/nachobust/FilmOrganizer) `src/rules.ts` (`ruleSuggestions`) | `f3e4252ad03a78aeff54aa1dc09f9ffd2d882107` | MIT | (c) 2026 nachobust |

The VS Code imports, config loader, and HTML preview from that parser are not included. Scene classification, dual dialogue, and the emphasis lexer are.

afterwriting-labs ships no LICENSE file. Its README states MIT. Copyright (c) 2015-2020 Piotr Jamróz. Permission is granted, free of charge, to deal in the software without restriction, including the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies, provided the copyright notice and this permission notice are included. The software is provided as is, without warranty.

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
| vite-plugin-pwa | 2.0.0 | MIT |
| pdfjs-dist | 6.5.438 | Apache-2.0 |
| zod | 4.6.7 | MIT |
| idb | 8.0.4 | ISC |
| browser-fs-access | 0.39.0 | Apache-2.0 |
| fflate | 0.8.3 | MIT |
| @dnd-kit/core | 6.3.1 | MIT |
| @dnd-kit/sortable | 10.0.0 | MIT |
| @dnd-kit/utilities | 3.2.2 | MIT |
| pdf-lib | 1.17.1 | MIT |
| @pdf-lib/fontkit | 1.1.1 | MIT |
| pdfmake | 0.3.16 | MIT |

Courier Prime, OFL-1.1. Files `public/fonts/script-latin-400.woff2` and `public/fonts/script-latin-700.woff2` are the latin subsets from Fontsource `courier-prime` 5.2.8, built from [quoteunquoteapps/CourierPrime](https://github.com/quoteunquoteapps/CourierPrime) at `7fd585a2dd4c1612c79b3308e300923d1c13df93`. `src/pdf/script-latin-400.ttf` is the Regular face from that same commit, embedded in script PDFs. Copyright 2015 The Courier Prime Project Authors. The licence is `public/fonts/OFL.txt`.

pdf.js (Apache-2.0) is bundled for later PDF import. Its worker is precached with the rest of the build. Copyright Mozilla and contributors.

`@axe-core/playwright` is MPL-2.0. The spec requires it for the accessibility checks. MPL-2.0 section 3.3 allows the rest of this project to stay under AGPL-3.0, so `check:licenses` allows that one licence in addition to the list in the build prompt. It does not allow other licences.

The checker reads the direct `dependencies` and `devDependencies`. A GPL-2.0-only test dependency fails it.

## Go Standard Library (BSD-3-Clause)

The `launcher/` binary links only the Go standard library:

> Copyright (c) 2009 The Go Authors. All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> - Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> - Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> - Neither the name of Google Inc. nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
