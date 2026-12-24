# Third-party notices

Otherlight itself is distributed under the [MIT License](LICENSE). Each dependency
keeps its own license and notices; the authoritative lists live in the checked-in
JavaScript lockfile and in the service and Apple package metadata.

The macOS-only Swift science package includes a DOP853 integrator ported from
SciPy 1.18.0 (`DOP853.swift` and `DOP853Coefficients.swift` under
`apps/apple/Packages/OtherlightScience/Sources/TransitScience/`). The port keeps
SciPy's licence, [given in full below](#scipy).

The Browser's real-system catalog records its provenance in the checked-in
snapshot metadata under `apps/browser/src/application/catalog/`. Review the
source terms before refreshing that dataset.

## Fonts

The Browser self-hosts three typefaces as subset, variable WOFF2 files under
`apps/browser/src/presentation/styles/fonts/`, each under the
[SIL Open Font License 1.1](https://openfontlicense.org). Each license text is
kept beside its font file.

| Typeface                   | Copyright                                                | Source                                                 |
| -------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| Atkinson Hyperlegible Next | 2020–2024 The Atkinson Hyperlegible Next Project Authors | github.com/googlefonts/atkinson-hyperlegible-next      |
| Atkinson Hyperlegible Mono | 2020–2024 The Atkinson Hyperlegible Mono Project Authors | github.com/googlefonts/atkinson-hyperlegible-next-mono |
| STIX Two Text              | 2001–2021 The STIX Fonts Project Authors                 | github.com/stipub/stixfonts                            |

The files were subset to Latin, Greek, general punctuation, arrows and the
mathematical symbols used in the interface; the variable weight axis is
retained. The screenshot tour is published with a copy of Atkinson Hyperlegible
Next and its license. The letters of the wordmark in
`apps/browser/public/brand/` are outlines of the same typeface.

## SciPy

```text
Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above
   copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided
   with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
