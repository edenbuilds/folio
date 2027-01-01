# Third-Party Licenses & Notices

Folio is dual-licensed under `MIT OR Apache-2.0` (`Copyright (c) 2026-2027 Omkar Sonawane / edenbuilds`).

This inventory is generated programmatically from `cargo metadata --format-version 1 --filter-platform aarch64-apple-darwin` and `package-lock.json`.
- **Rust / Cargo crates:** 406 resolved third-party packages
- **JavaScript / npm packages:** 253 resolved third-party packages

## Explicit Project & Pattern Attributions

| Project | License | Usage & Attribution |
| --- | --- | --- |
| [@extend-ai/react-xlsx](https://github.com/extend-hq/react-xlsx) | MIT License | Local XLSX spreadsheet viewer, formula engine, and editor (`0.27.1`) using `duke_sheets_wasm_bg.wasm`. Copyright (c) 2026 CrowdView Inc, dba Extend. Optional embedded font, chart, and art chunks are excluded at build time to stay under the 10 MB DMG budget. |
| [extend-hq/ui](https://github.com/extend-hq/ui) | MIT License | Layout block, confidence, and citation review UI patterns adapted for Folio document viewers. Copyright (c) 2026 CrowdView Inc, dba Extend. Portions Copyright (c) 2023 shadcn. |
| [shadcn-labs/mcpcn](https://github.com/shadcn-labs/mcpcn) | MIT License | MCP connection modal and client card UI patterns adapted for Connect to AI. Copyright (c) 2026 Shadcn Labs. |
| [DavidHDev/react-bits](https://github.com/DavidHDev/react-bits) | MIT + Commons Clause License Condition v1.0 | Interactive UI pattern reference. Copyright (c) 2026 David Haz. |
| [firecrawl/pdf-inspector](https://github.com/firecrawl/pdf-inspector) | MIT License | Direct Rust dependency in `folio-core` for PDF classification, OCR detection, and Markdown extraction. |
| [mindsurf0176/opendocs](https://github.com/mindsurf0176/opendocs) | MIT License | English-only feature inspiration. Zero source code or assets copied. |
| [iib0011/omni-tools](https://github.com/iib0011/omni-tools) | MIT License | Document utility concept inspiration. Reimplemented cleanly in pure TypeScript (`src/lib/docTools.ts`) and HTML5 Canvas. |
| [bzsanti/oxidizePdf](https://github.com/bzsanti/oxidizePdf) | MIT License | Audited during PDF tooling design. Not bundled because `pdf-lib` (MIT) and `pdfjs-dist` (Apache-2.0) already cover required features. |

## Zero-Code-Reuse & External Tool Notes

| Project | License | Status in Folio |
| --- | --- | --- |
| [jgm/pandoc](https://github.com/jgm/pandoc) | GPL-2.0 | **Never bundled or copied.** Zero code reused. Folio only supports optional runtime detection and invocation of a user-installed external `pandoc` binary on `PATH` with direct process arguments and no shell interpolation. |
| [Stirling-Tools/Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF) | Mixed MIT + Proprietary | **Zero code reused.** PDF operations are implemented cleanly in `src/lib/pdfTools.ts` on top of `pdf-lib` (MIT) and `pdfjs-dist` (Apache-2.0). |
| [bhaskatripathi/pdfGPT](https://github.com/bhaskatripathi/pdfGPT) | No OSS license | **Zero code reused.** Reviewed strictly for architecture awareness. |

### Notable Attribution Texts

#### @extend-ai/react-xlsx (MIT License)
```text
MIT License

Copyright (c) 2026 CrowdView Inc, dba Extend

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

#### extend-hq/ui (MIT License)
```text
MIT License
Copyright (c) 2026 CrowdView Inc, dba Extend
Portions Copyright (c) 2023 shadcn
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
```

#### shadcn-labs/mcpcn (MIT License)
```text
MIT License
Copyright (c) 2026 Shadcn Labs
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
```

#### DavidHDev/react-bits (MIT + Commons Clause License Condition v1.0)
```text
Copyright (c) 2026 David Haz
Licensed under MIT License with Commons Clause License Condition v1.0.
```

#### firecrawl/pdf-inspector (MIT License)
```text
MIT License
Copyright (c) 2026 Firecrawl
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
```

## Rust / Cargo Dependencies (Generated from `cargo metadata`)

| Crate | Version | License | Repository |
| --- | --- | --- | --- |
| `adler2` | `2.0.1` | `0BSD OR MIT OR Apache-2.0` | [https://github.com/oyvindln/adler2](https://github.com/oyvindln/adler2) |
| `adler32furious` | `0.1.3` | `MIT OR Apache-2.0` | [https://github.com/srijs/adler32furious](https://github.com/srijs/adler32furious) |
| `aes` | `0.9.4` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/block-ciphers](https://github.com/RustCrypto/block-ciphers) |
| `aho-corasick` | `1.1.5` | `Unlicense OR MIT` | [https://github.com/BurntSushi/aho-corasick](https://github.com/BurntSushi/aho-corasick) |
| `alloc-no-stdlib` | `2.0.4` | `BSD-3-Clause` | [https://github.com/dropbox/rust-alloc-no-stdlib](https://github.com/dropbox/rust-alloc-no-stdlib) |
| `alloc-no-stdlib` | `3.0.0` | `BSD-3-Clause` | [https://github.com/dropbox/rust-alloc-no-stdlib](https://github.com/dropbox/rust-alloc-no-stdlib) |
| `alloc-stdlib` | `0.2.4` | `BSD-3-Clause` | [https://github.com/dropbox/rust-alloc-no-stdlib](https://github.com/dropbox/rust-alloc-no-stdlib) |
| `alloc-stdlib` | `0.3.0` | `BSD-3-Clause` | [https://github.com/dropbox/rust-alloc-no-stdlib](https://github.com/dropbox/rust-alloc-no-stdlib) |
| `anstream` | `1.0.1` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/anstyle.git](https://github.com/rust-cli/anstyle.git) |
| `anstyle` | `1.0.15` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/anstyle.git](https://github.com/rust-cli/anstyle.git) |
| `anstyle-parse` | `1.0.1` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/anstyle.git](https://github.com/rust-cli/anstyle.git) |
| `anstyle-query` | `1.1.6` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/anstyle.git](https://github.com/rust-cli/anstyle.git) |
| `anyhow` | `1.0.105` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/anyhow](https://github.com/dtolnay/anyhow) |
| `atoi_simd` | `0.18.1` | `MIT OR Apache-2.0` | [https://github.com/RoDmitry/atoi_simd](https://github.com/RoDmitry/atoi_simd) |
| `atomic-waker` | `1.1.2` | `Apache-2.0 OR MIT` | [https://github.com/smol-rs/atomic-waker](https://github.com/smol-rs/atomic-waker) |
| `autocfg` | `1.5.2` | `Apache-2.0 OR MIT` | [https://github.com/cuviper/autocfg](https://github.com/cuviper/autocfg) |
| `aws-lc-rs` | `1.20.0` | `ISC AND (Apache-2.0 OR ISC)` | [https://github.com/aws/aws-lc-rs](https://github.com/aws/aws-lc-rs) |
| `aws-lc-sys` | `0.48.0` | `ISC AND (Apache-2.0 OR ISC) AND Apache-2.0 AND MIT AND BSD-3-Clause AND (Apache-2.0 OR ISC OR MIT) AND (Apache-2.0 OR ISC OR MIT-0)` | [https://github.com/aws/aws-lc-rs](https://github.com/aws/aws-lc-rs) |
| `base64` | `0.21.7` | `MIT OR Apache-2.0` | [https://github.com/marshallpierce/rust-base64](https://github.com/marshallpierce/rust-base64) |
| `base64` | `0.22.1` | `MIT OR Apache-2.0` | [https://github.com/marshallpierce/rust-base64](https://github.com/marshallpierce/rust-base64) |
| `base64` | `0.23.1` | `MIT OR Apache-2.0` | [https://github.com/marshallpierce/rust-base64](https://github.com/marshallpierce/rust-base64) |
| `bincode` | `1.3.3` | `MIT` | [https://github.com/servo/bincode](https://github.com/servo/bincode) |
| `bit-set` | `0.11.1` | `Apache-2.0 OR MIT` | [https://github.com/contain-rs/bit-vec](https://github.com/contain-rs/bit-vec) |
| `bit-set` | `0.8.0` | `Apache-2.0 OR MIT` | [https://github.com/contain-rs/bit-set](https://github.com/contain-rs/bit-set) |
| `bit-vec` | `0.10.2` | `Apache-2.0 OR MIT` | [https://github.com/contain-rs/bit-vec](https://github.com/contain-rs/bit-vec) |
| `bit-vec` | `0.8.0` | `Apache-2.0 OR MIT` | [https://github.com/contain-rs/bit-vec](https://github.com/contain-rs/bit-vec) |
| `bitflags` | `2.13.4` | `MIT OR Apache-2.0` | [https://github.com/bitflags/bitflags](https://github.com/bitflags/bitflags) |
| `block-buffer` | `0.12.3` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `block-padding` | `0.4.2` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `block2` | `0.6.2` | `MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `bon` | `3.11.0` | `MIT OR Apache-2.0` | [https://github.com/elastio/bon](https://github.com/elastio/bon) |
| `bon-macros` | `3.11.0` | `MIT OR Apache-2.0` | [https://github.com/elastio/bon](https://github.com/elastio/bon) |
| `brotli` | `9.1.6` | `BSD-3-Clause AND MIT` | [https://github.com/dropbox/rust-brotli](https://github.com/dropbox/rust-brotli) |
| `brotli-decompressor` | `5.0.3` | `BSD-3-Clause/MIT` | [https://github.com/dropbox/rust-brotli-decompressor](https://github.com/dropbox/rust-brotli-decompressor) |
| `brotli-decompressor` | `6.4.2` | `BSD-3-Clause/MIT` | [https://github.com/dropbox/rust-brotli-decompressor](https://github.com/dropbox/rust-brotli-decompressor) |
| `bumpalo` | `3.20.4` | `MIT OR Apache-2.0` | [https://github.com/fitzgen/bumpalo](https://github.com/fitzgen/bumpalo) |
| `bytemuck` | `1.25.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/Lokathor/bytemuck](https://github.com/Lokathor/bytemuck) |
| `byteorder` | `1.5.1` | `Unlicense OR MIT` | [https://github.com/BurntSushi/byteorder](https://github.com/BurntSushi/byteorder) |
| `bytes` | `1.12.2` | `MIT` | [https://github.com/tokio-rs/bytes](https://github.com/tokio-rs/bytes) |
| `calamine` | `0.38.0` | `MIT` | [https://github.com/tafia/calamine](https://github.com/tafia/calamine) |
| `camino` | `1.2.6` | `MIT OR Apache-2.0` | [https://github.com/camino-rs/camino](https://github.com/camino-rs/camino) |
| `cargo-platform` | `0.3.5` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/cargo](https://github.com/rust-lang/cargo) |
| `cargo_metadata` | `0.23.1` | `MIT` | [https://github.com/oli-obk/cargo_metadata](https://github.com/oli-obk/cargo_metadata) |
| `cargo_toml` | `1.0.1` | `Apache-2.0 OR MIT` | [https://gitlab.com/lib.rs/cargo_toml](https://gitlab.com/lib.rs/cargo_toml) |
| `caseless` | `0.2.2` | `MIT` | [https://github.com/unicode-rs/rust-caseless](https://github.com/unicode-rs/rust-caseless) |
| `cbc` | `0.2.1` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/block-modes](https://github.com/RustCrypto/block-modes) |
| `cc` | `1.16.0` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/cc-rs](https://github.com/rust-lang/cc-rs) |
| `cfb` | `0.14.0` | `MIT` | [https://github.com/mdsteele/rust-cfb](https://github.com/mdsteele/rust-cfb) |
| `cfg-if` | `1.0.5` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/cfg-if](https://github.com/rust-lang/cfg-if) |
| `cfg_aliases` | `0.2.2` | `MIT` | [https://github.com/katharostech/cfg_aliases](https://github.com/katharostech/cfg_aliases) |
| `chacha20` | `0.10.2` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/stream-ciphers](https://github.com/RustCrypto/stream-ciphers) |
| `chrono` | `0.4.46` | `MIT OR Apache-2.0` | [https://github.com/chronotope/chrono](https://github.com/chronotope/chrono) |
| `cipher` | `0.5.3` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/traits](https://github.com/RustCrypto/traits) |
| `clap` | `4.6.10` | `MIT OR Apache-2.0` | [https://github.com/clap-rs/clap](https://github.com/clap-rs/clap) |
| `clap_builder` | `4.6.10` | `MIT OR Apache-2.0` | [https://github.com/clap-rs/clap](https://github.com/clap-rs/clap) |
| `clap_derive` | `4.6.9` | `MIT OR Apache-2.0` | [https://github.com/clap-rs/clap](https://github.com/clap-rs/clap) |
| `clap_lex` | `1.1.2` | `MIT OR Apache-2.0` | [https://github.com/clap-rs/clap](https://github.com/clap-rs/clap) |
| `cmake` | `0.1.58` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/cmake-rs](https://github.com/rust-lang/cmake-rs) |
| `cmov` | `0.5.4` | `Apache-2.0 OR MIT` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `codepage` | `0.1.3` | `Apache-2.0 OR MIT` | [https://github.com/hsivonen/codepage](https://github.com/hsivonen/codepage) |
| `colorchoice` | `1.0.6` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/anstyle.git](https://github.com/rust-cli/anstyle.git) |
| `comrak` | `1.5.0` | `BSD-2-Clause` | [https://github.com/kivikakk/comrak](https://github.com/kivikakk/comrak) |
| `const-oid` | `0.10.3` | `Apache-2.0 OR MIT` | [https://github.com/RustCrypto/formats](https://github.com/RustCrypto/formats) |
| `constant_time_eq` | `0.6.2` | `CC0-1.0 OR MIT-0 OR Apache-2.0` | [https://codeberg.org/cesarb/constant_time_eq](https://codeberg.org/cesarb/constant_time_eq) |
| `cookie` | `0.18.4` | `MIT OR Apache-2.0` | [https://github.com/SergioBenitez/cookie-rs](https://github.com/SergioBenitez/cookie-rs) |
| `core-foundation` | `0.10.1` | `MIT OR Apache-2.0` | [https://github.com/servo/core-foundation-rs](https://github.com/servo/core-foundation-rs) |
| `core-foundation-sys` | `0.8.7` | `MIT OR Apache-2.0` | [https://github.com/servo/core-foundation-rs](https://github.com/servo/core-foundation-rs) |
| `cpubits` | `0.1.1` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `cpufeatures` | `0.3.2` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `crc32fast` | `1.5.6` | `MIT OR Apache-2.0` | [https://github.com/srijs/rust-crc32fast](https://github.com/srijs/rust-crc32fast) |
| `crossbeam-channel` | `0.5.17` | `MIT OR Apache-2.0` | [https://github.com/crossbeam-rs/crossbeam](https://github.com/crossbeam-rs/crossbeam) |
| `crossbeam-deque` | `0.8.8` | `MIT OR Apache-2.0` | [https://github.com/crossbeam-rs/crossbeam](https://github.com/crossbeam-rs/crossbeam) |
| `crossbeam-epoch` | `0.9.21` | `MIT OR Apache-2.0` | [https://github.com/crossbeam-rs/crossbeam](https://github.com/crossbeam-rs/crossbeam) |
| `crossbeam-utils` | `0.8.23` | `MIT OR Apache-2.0` | [https://github.com/crossbeam-rs/crossbeam](https://github.com/crossbeam-rs/crossbeam) |
| `crypto-common` | `0.2.2` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/traits](https://github.com/RustCrypto/traits) |
| `cssparser` | `0.38.0` | `MPL-2.0` | [https://github.com/servo/rust-cssparser](https://github.com/servo/rust-cssparser) |
| `cssparser-macros` | `0.7.1` | `MPL-2.0` | [https://github.com/servo/rust-cssparser](https://github.com/servo/rust-cssparser) |
| `csv` | `1.4.0` | `Unlicense/MIT` | [https://github.com/BurntSushi/rust-csv](https://github.com/BurntSushi/rust-csv) |
| `csv-core` | `0.1.13` | `Unlicense/MIT` | [https://github.com/BurntSushi/rust-csv](https://github.com/BurntSushi/rust-csv) |
| `ctor` | `1.0.15` | `Apache-2.0 OR MIT` | [https://github.com/mmastrac/linktime](https://github.com/mmastrac/linktime) |
| `ctutils` | `0.4.9` | `Apache-2.0 OR MIT` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `darling` | `0.24.1` | `MIT` | [https://github.com/TedDriggs/darling](https://github.com/TedDriggs/darling) |
| `darling_core` | `0.24.1` | `MIT` | [https://github.com/TedDriggs/darling](https://github.com/TedDriggs/darling) |
| `darling_macro` | `0.24.1` | `MIT` | [https://github.com/TedDriggs/darling](https://github.com/TedDriggs/darling) |
| `debug_unsafe` | `0.1.4` | `MIT OR Apache-2.0` | [https://github.com/RoDmitry/debug_unsafe](https://github.com/RoDmitry/debug_unsafe) |
| `deranged` | `0.5.9` | `MIT OR Apache-2.0` | [https://github.com/jhpratt/deranged](https://github.com/jhpratt/deranged) |
| `derive_more` | `2.1.1` | `MIT` | [https://github.com/JelteF/derive_more](https://github.com/JelteF/derive_more) |
| `derive_more-impl` | `2.1.1` | `MIT` | [https://github.com/JelteF/derive_more](https://github.com/JelteF/derive_more) |
| `digest` | `0.11.3` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/traits](https://github.com/RustCrypto/traits) |
| `dirs` | `7.0.0` | `MIT OR Apache-2.0` | [https://codeberg.org/dirs/dirs-rs](https://codeberg.org/dirs/dirs-rs) |
| `dirs-sys` | `0.5.0` | `MIT OR Apache-2.0` | [https://github.com/dirs-dev/dirs-sys-rs](https://github.com/dirs-dev/dirs-sys-rs) |
| `dispatch2` | `0.3.1` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `displaydoc` | `0.2.7` | `MIT OR Apache-2.0` | [https://github.com/yaahc/displaydoc](https://github.com/yaahc/displaydoc) |
| `dom_query` | `0.30.1` | `MIT` | [https://github.com/niklak/dom_query](https://github.com/niklak/dom_query) |
| `dpi` | `0.1.2` | `Apache-2.0 AND MIT` | [https://github.com/rust-windowing/winit](https://github.com/rust-windowing/winit) |
| `dtoa` | `1.0.11` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/dtoa](https://github.com/dtolnay/dtoa) |
| `dtoa-short` | `0.3.5` | `MPL-2.0` | [https://github.com/upsuper/dtoa-short](https://github.com/upsuper/dtoa-short) |
| `dunce` | `1.0.5` | `CC0-1.0 OR MIT-0 OR Apache-2.0` | [https://gitlab.com/kornelski/dunce](https://gitlab.com/kornelski/dunce) |
| `dyn-clone` | `1.0.20` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/dyn-clone](https://github.com/dtolnay/dyn-clone) |
| `ecb` | `0.2.1` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/block-modes](https://github.com/RustCrypto/block-modes) |
| `either` | `1.19.0` | `MIT OR Apache-2.0` | [https://github.com/rayon-rs/either](https://github.com/rayon-rs/either) |
| `embed-resource` | `3.0.12` | `MIT` | [https://github.com/nabijaczleweli/rust-embed-resource](https://github.com/nabijaczleweli/rust-embed-resource) |
| `embed_plist` | `1.2.2` | `MIT OR Apache-2.0` | [https://github.com/nvzqz/embed-plist-rs](https://github.com/nvzqz/embed-plist-rs) |
| `emojis` | `0.9.1` | `(MIT OR Apache-2.0) AND Unicode-3.0` | [https://github.com/rossmacarthur/emojis](https://github.com/rossmacarthur/emojis) |
| `encoding_rs` | `0.8.44` | `(Apache-2.0 OR MIT) AND BSD-3-Clause` | [https://github.com/hsivonen/encoding_rs](https://github.com/hsivonen/encoding_rs) |
| `entities` | `1.0.1` | `MIT` | [https://github.com/p-jackson/entities](https://github.com/p-jackson/entities) |
| `env_filter` | `2.1.0` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/env_logger](https://github.com/rust-cli/env_logger) |
| `env_logger` | `0.11.13` | `MIT OR Apache-2.0` | [https://github.com/rust-cli/env_logger](https://github.com/rust-cli/env_logger) |
| `equivalent` | `1.0.3` | `Apache-2.0 OR MIT` | [https://github.com/indexmap-rs/equivalent](https://github.com/indexmap-rs/equivalent) |
| `erased-serde` | `0.4.12` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/erased-serde](https://github.com/dtolnay/erased-serde) |
| `errno` | `0.3.15` | `MIT OR Apache-2.0` | [https://github.com/lambda-fairy/rust-errno](https://github.com/lambda-fairy/rust-errno) |
| `fancy-regex` | `0.16.2` | `MIT` | [https://github.com/fancy-regex/fancy-regex](https://github.com/fancy-regex/fancy-regex) |
| `fancy-regex` | `0.18.0` | `MIT` | [https://github.com/fancy-regex/fancy-regex](https://github.com/fancy-regex/fancy-regex) |
| `fast-float2` | `0.2.4` | `MIT OR Apache-2.0` | [https://github.com/Alexhuszagh/fast-float-rust](https://github.com/Alexhuszagh/fast-float-rust) |
| `fastrand` | `2.5.0` | `Apache-2.0 OR MIT` | [https://github.com/smol-rs/fastrand](https://github.com/smol-rs/fastrand) |
| `fdeflate` | `0.3.7` | `MIT OR Apache-2.0` | [https://github.com/image-rs/fdeflate](https://github.com/image-rs/fdeflate) |
| `fearless_simd` | `1.4.0` | `Apache-2.0 OR MIT` | [https://github.com/linebender/fearless_simd](https://github.com/linebender/fearless_simd) |
| `fearless_simd_macros` | `0.1.0` | `Apache-2.0 OR MIT` | [https://github.com/linebender/fearless_simd](https://github.com/linebender/fearless_simd) |
| `filetime` | `0.2.30` | `MIT/Apache-2.0` | [https://github.com/alexcrichton/filetime](https://github.com/alexcrichton/filetime) |
| `find-msvc-tools` | `0.1.18` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/cc-rs](https://github.com/rust-lang/cc-rs) |
| `finl_unicode` | `1.5.1` | `(MIT OR Apache-2.0) AND Unicode-DFS-2016` | [https://github.com/dahosek/finl_unicode](https://github.com/dahosek/finl_unicode) |
| `flate2` | `1.2.0` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/flate2-rs](https://github.com/rust-lang/flate2-rs) |
| `fmt2io` | `1.0.0` | `MITNFA` | [https://github.com/Kixunil/fmt2io](https://github.com/Kixunil/fmt2io) |
| `fnv` | `1.0.7` | `Apache-2.0 / MIT` | [https://github.com/servo/rust-fnv](https://github.com/servo/rust-fnv) |
| `foldhash` | `0.2.0` | `Zlib` | [https://github.com/orlp/foldhash](https://github.com/orlp/foldhash) |
| `form_urlencoded` | `1.2.3` | `MIT OR Apache-2.0` | [https://github.com/servo/rust-url](https://github.com/servo/rust-url) |
| `futures-channel` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-core` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-io` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-macro` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-sink` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-task` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `futures-util` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| `getrandom` | `0.2.17` | `MIT OR Apache-2.0` | [https://github.com/rust-random/getrandom](https://github.com/rust-random/getrandom) |
| `getrandom` | `0.3.4` | `MIT OR Apache-2.0` | [https://github.com/rust-random/getrandom](https://github.com/rust-random/getrandom) |
| `getrandom` | `0.4.4` | `MIT OR Apache-2.0` | [https://github.com/rust-random/getrandom](https://github.com/rust-random/getrandom) |
| `glob` | `0.3.4` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/glob](https://github.com/rust-lang/glob) |
| `hashbrown` | `0.12.3` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/hashbrown](https://github.com/rust-lang/hashbrown) |
| `hashbrown` | `0.17.2` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/hashbrown](https://github.com/rust-lang/hashbrown) |
| `heck` | `0.5.0` | `MIT OR Apache-2.0` | [https://github.com/withoutboats/heck](https://github.com/withoutboats/heck) |
| `hmac` | `0.13.0` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/MACs](https://github.com/RustCrypto/MACs) |
| `html5ever` | `0.40.1` | `MIT OR Apache-2.0` | [https://github.com/servo/html5ever](https://github.com/servo/html5ever) |
| `html5gum` | `0.8.4` | `MIT` | [https://github.com/untitaker/html5gum](https://github.com/untitaker/html5gum) |
| `http` | `1.6.0` | `MIT OR Apache-2.0` | [https://github.com/hyperium/http](https://github.com/hyperium/http) |
| `http-body` | `1.1.0` | `MIT` | [https://github.com/hyperium/http-body](https://github.com/hyperium/http-body) |
| `http-body-util` | `0.1.5` | `MIT` | [https://github.com/hyperium/http-body](https://github.com/hyperium/http-body) |
| `httparse` | `1.10.1` | `MIT OR Apache-2.0` | [https://github.com/seanmonstar/httparse](https://github.com/seanmonstar/httparse) |
| `hybrid-array` | `0.4.16` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/hybrid-array](https://github.com/RustCrypto/hybrid-array) |
| `hyper` | `1.13.1` | `MIT` | [https://github.com/hyperium/hyper](https://github.com/hyperium/hyper) |
| `hyper-rustls` | `0.27.11` | `Apache-2.0 OR ISC OR MIT` | [https://github.com/rustls/hyper-rustls](https://github.com/rustls/hyper-rustls) |
| `hyper-util` | `0.1.23` | `MIT` | [https://github.com/hyperium/hyper-util](https://github.com/hyperium/hyper-util) |
| `iana-time-zone` | `0.1.65` | `MIT OR Apache-2.0` | [https://github.com/strawlab/iana-time-zone](https://github.com/strawlab/iana-time-zone) |
| `ico` | `0.6.0` | `MIT` | [https://github.com/mdsteele/rust-ico](https://github.com/mdsteele/rust-ico) |
| `icu_collections` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_locale_core` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_normalizer` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_normalizer_data` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_properties` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_properties_data` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `icu_provider` | `2.4.0` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `ident_case` | `1.0.1` | `MIT/Apache-2.0` | [https://github.com/TedDriggs/ident_case](https://github.com/TedDriggs/ident_case) |
| `idna` | `1.1.0` | `MIT OR Apache-2.0` | [https://github.com/servo/rust-url/](https://github.com/servo/rust-url/) |
| `idna_adapter` | `1.2.2` | `Apache-2.0 OR MIT` | [https://github.com/hsivonen/idna_adapter](https://github.com/hsivonen/idna_adapter) |
| `imagesize` | `0.14.0` | `MIT` | [https://github.com/Roughsketch/imagesize](https://github.com/Roughsketch/imagesize) |
| `include_dir` | `0.7.4` | `MIT` | [https://github.com/Michael-F-Bryan/include_dir](https://github.com/Michael-F-Bryan/include_dir) |
| `include_dir_macros` | `0.7.4` | `MIT` | [https://github.com/Michael-F-Bryan/include_dir](https://github.com/Michael-F-Bryan/include_dir) |
| `indexmap` | `1.9.3` | `Apache-2.0 OR MIT` | [https://github.com/bluss/indexmap](https://github.com/bluss/indexmap) |
| `indexmap` | `2.15.0` | `Apache-2.0 OR MIT` | [https://github.com/indexmap-rs/indexmap](https://github.com/indexmap-rs/indexmap) |
| `infer` | `0.22.0` | `MIT` | [https://github.com/bojand/infer](https://github.com/bojand/infer) |
| `inout` | `0.2.6` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `ipnet` | `2.12.3` | `MIT OR Apache-2.0` | [https://github.com/krisprice/ipnet](https://github.com/krisprice/ipnet) |
| `is_terminal_polyfill` | `1.70.2` | `MIT OR Apache-2.0` | [https://github.com/polyfill-rs/is_terminal_polyfill](https://github.com/polyfill-rs/is_terminal_polyfill) |
| `itoa` | `1.0.19` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/itoa](https://github.com/dtolnay/itoa) |
| `jetscii` | `0.5.3` | `MIT OR Apache-2.0` | [https://github.com/shepmaster/jetscii](https://github.com/shepmaster/jetscii) |
| `jiff` | `0.2.46` | `Unlicense OR MIT` | [https://github.com/BurntSushi/jiff](https://github.com/BurntSushi/jiff) |
| `jiff` | `1.1.1` | `Unlicense OR MIT` | [https://github.com/BurntSushi/jiff](https://github.com/BurntSushi/jiff) |
| `jiff-core` | `0.1.8` | `Unlicense OR MIT` | [https://github.com/BurntSushi/jiff](https://github.com/BurntSushi/jiff) |
| `jiff-core` | `1.1.1` | `Unlicense OR MIT` | [https://github.com/BurntSushi/jiff](https://github.com/BurntSushi/jiff) |
| `jobserver` | `0.1.36` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/jobserver-rs](https://github.com/rust-lang/jobserver-rs) |
| `json-patch` | `5.0.0` | `MIT/Apache-2.0` | [https://github.com/idubrov/json-patch](https://github.com/idubrov/json-patch) |
| `jsonptr` | `0.8.2` | `MIT OR Apache-2.0` | [https://github.com/chanced/jsonptr](https://github.com/chanced/jsonptr) |
| `keyboard-types` | `0.8.3` | `MIT OR Apache-2.0` | [https://github.com/rust-windowing/keyboard-types](https://github.com/rust-windowing/keyboard-types) |
| `libc` | `0.2.192` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/libc](https://github.com/rust-lang/libc) |
| `linked-hash-map` | `0.5.6` | `MIT/Apache-2.0` | [https://github.com/contain-rs/linked-hash-map](https://github.com/contain-rs/linked-hash-map) |
| `litemap` | `0.8.3` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `lock_api` | `0.4.14` | `MIT OR Apache-2.0` | [https://github.com/Amanieu/parking_lot](https://github.com/Amanieu/parking_lot) |
| `log` | `0.4.35` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/log](https://github.com/rust-lang/log) |
| `lopdf` | `0.45.0` | `MIT` | [https://github.com/J-F-Liu/lopdf.git](https://github.com/J-F-Liu/lopdf.git) |
| `lru-slab` | `0.1.3` | `MIT OR Apache-2.0 OR Zlib` | [https://github.com/Ralith/lru-slab](https://github.com/Ralith/lru-slab) |
| `markup5ever` | `0.40.0` | `MIT OR Apache-2.0` | [https://github.com/servo/html5ever](https://github.com/servo/html5ever) |
| `md-5` | `0.11.0` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/hashes](https://github.com/RustCrypto/hashes) |
| `memchr` | `2.8.4` | `Unlicense OR MIT` | [https://github.com/BurntSushi/memchr](https://github.com/BurntSushi/memchr) |
| `memchr-n` | `0.1.10` | `MIT OR Apache-2.0` | [https://github.com/Dr-Emann/memchr_n](https://github.com/Dr-Emann/memchr_n) |
| `mime` | `0.3.18` | `MIT OR Apache-2.0` | [https://github.com/hyperium/mime](https://github.com/hyperium/mime) |
| `minisign-verify` | `0.3.2` | `MIT` | [https://github.com/jedisct1/rust-minisign-verify](https://github.com/jedisct1/rust-minisign-verify) |
| `miniz_oxide` | `0.8.9` | `MIT OR Zlib OR Apache-2.0` | [https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide](https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide) |
| `miniz_oxide` | `0.9.1` | `MIT OR Zlib OR Apache-2.0` | [https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide](https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide) |
| `mio` | `1.2.6` | `MIT` | [https://github.com/tokio-rs/mio](https://github.com/tokio-rs/mio) |
| `muda` | `0.22.3` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/muda](https://github.com/tauri-apps/muda) |
| `multiversion_no_op` | `1.0.0` | `Apache-2.0 OR MIT` | [https://github.com/hsivonen/multiversion_no_op](https://github.com/hsivonen/multiversion_no_op) |
| `new_debug_unreachable` | `1.0.6` | `MIT` | [https://github.com/mbrubeck/rust-debug-unreachable](https://github.com/mbrubeck/rust-debug-unreachable) |
| `nix` | `0.32.0` | `MIT` | [https://github.com/nix-rust/nix](https://github.com/nix-rust/nix) |
| `nom` | `8.0.0` | `MIT` | [https://github.com/rust-bakery/nom](https://github.com/rust-bakery/nom) |
| `num-conv` | `0.2.2` | `MIT OR Apache-2.0` | [https://github.com/jhpratt/num-conv](https://github.com/jhpratt/num-conv) |
| `num-traits` | `0.2.19` | `MIT OR Apache-2.0` | [https://github.com/rust-num/num-traits](https://github.com/rust-num/num-traits) |
| `objc2` | `0.6.5` | `MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-app-kit` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-core-foundation` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-core-graphics` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-core-video` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-encode` | `4.1.0` | `MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-exception-helper` | `0.1.1` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-foundation` | `0.3.2` | `MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-io-surface` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-osa-kit` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-quartz-core` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-uniform-type-identifiers` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `objc2-web-kit` | `0.3.2` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/madsmtm/objc2](https://github.com/madsmtm/objc2) |
| `once_cell` | `1.21.4` | `MIT OR Apache-2.0` | [https://github.com/matklad/once_cell](https://github.com/matklad/once_cell) |
| `onig` | `6.5.3` | `MIT` | [https://github.com/iwillspeak/rust-onig](https://github.com/iwillspeak/rust-onig) |
| `onig_sys` | `69.9.3` | `MIT` | [https://github.com/rust-onig/rust-onig](https://github.com/rust-onig/rust-onig) |
| `option-ext` | `0.2.0` | `MPL-2.0` | [https://github.com/soc/option-ext.git](https://github.com/soc/option-ext.git) |
| `osakit` | `0.3.1` | `MIT OR Apache-2.0` | [https://github.com/mdevils/rust-osakit](https://github.com/mdevils/rust-osakit) |
| `parking_lot` | `0.12.5` | `MIT OR Apache-2.0` | [https://github.com/Amanieu/parking_lot](https://github.com/Amanieu/parking_lot) |
| `parking_lot_core` | `0.9.12` | `MIT OR Apache-2.0` | [https://github.com/Amanieu/parking_lot](https://github.com/Amanieu/parking_lot) |
| `pdf-inspector` | `1.27.2` | `MIT` | [https://github.com/firecrawl/pdf-inspector](https://github.com/firecrawl/pdf-inspector) |
| `percent-encoding` | `2.3.2` | `MIT OR Apache-2.0` | [https://github.com/servo/rust-url/](https://github.com/servo/rust-url/) |
| `phf` | `0.13.1` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf` | `0.14.0` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf_codegen` | `0.14.0` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf_generator` | `0.14.0` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf_macros` | `0.14.0` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf_shared` | `0.13.1` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `phf_shared` | `0.14.0` | `MIT` | [https://github.com/rust-phf/rust-phf](https://github.com/rust-phf/rust-phf) |
| `pin-project-lite` | `0.2.19` | `Apache-2.0 OR MIT` | [https://github.com/taiki-e/pin-project-lite](https://github.com/taiki-e/pin-project-lite) |
| `pkg-config` | `0.3.34` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/pkg-config-rs](https://github.com/rust-lang/pkg-config-rs) |
| `plist` | `1.11.1` | `MIT` | [https://github.com/ebarnard/rust-plist/](https://github.com/ebarnard/rust-plist/) |
| `png` | `0.18.1` | `MIT OR Apache-2.0` | [https://github.com/image-rs/image-png](https://github.com/image-rs/image-png) |
| `potential_utf` | `0.1.6` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `powerfmt` | `0.2.1` | `MIT OR Apache-2.0` | [https://github.com/jhpratt/powerfmt](https://github.com/jhpratt/powerfmt) |
| `precomputed-hash` | `0.1.1` | `MIT` | [https://github.com/emilio/precomputed-hash](https://github.com/emilio/precomputed-hash) |
| `prettyplease` | `0.3.2` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/prettyplease](https://github.com/dtolnay/prettyplease) |
| `proc-macro2` | `1.0.113` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/proc-macro2](https://github.com/dtolnay/proc-macro2) |
| `quick-xml` | `0.41.0` | `MIT` | [https://github.com/tafia/quick-xml](https://github.com/tafia/quick-xml) |
| `quick-xml` | `0.42.0` | `MIT` | [https://github.com/tafia/quick-xml](https://github.com/tafia/quick-xml) |
| `quick-xml` | `0.43.0` | `MIT` | [https://github.com/tafia/quick-xml](https://github.com/tafia/quick-xml) |
| `quinn` | `0.11.12` | `MIT OR Apache-2.0` | [https://github.com/quinn-rs/quinn](https://github.com/quinn-rs/quinn) |
| `quinn-proto` | `0.11.19` | `MIT OR Apache-2.0` | [https://github.com/quinn-rs/quinn](https://github.com/quinn-rs/quinn) |
| `quinn-udp` | `0.5.16` | `MIT OR Apache-2.0` | [https://github.com/quinn-rs/quinn](https://github.com/quinn-rs/quinn) |
| `quote` | `1.0.47` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/quote](https://github.com/dtolnay/quote) |
| `rand` | `0.10.5` | `MIT OR Apache-2.0` | [https://github.com/rust-random/rand](https://github.com/rust-random/rand) |
| `rand_core` | `0.10.1` | `MIT OR Apache-2.0` | [https://github.com/rust-random/rand_core](https://github.com/rust-random/rand_core) |
| `rand_pcg` | `0.10.3` | `MIT OR Apache-2.0` | [https://github.com/rust-random/rngs](https://github.com/rust-random/rngs) |
| `rangemap` | `1.10.0` | `MIT/Apache-2.0` | [https://github.com/jeffparsons/rangemap](https://github.com/jeffparsons/rangemap) |
| `raw-window-handle` | `0.6.2` | `MIT OR Apache-2.0 OR Zlib` | [https://github.com/rust-windowing/raw-window-handle](https://github.com/rust-windowing/raw-window-handle) |
| `rayon` | `1.12.0` | `MIT OR Apache-2.0` | [https://github.com/rayon-rs/rayon](https://github.com/rayon-rs/rayon) |
| `rayon-core` | `1.13.0` | `MIT OR Apache-2.0` | [https://github.com/rayon-rs/rayon](https://github.com/rayon-rs/rayon) |
| `regex` | `1.13.2` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/regex](https://github.com/rust-lang/regex) |
| `regex-automata` | `0.4.19` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/regex](https://github.com/rust-lang/regex) |
| `regex-syntax` | `0.8.12` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/regex](https://github.com/rust-lang/regex) |
| `reqwest` | `0.13.6` | `MIT OR Apache-2.0` | [https://github.com/seanmonstar/reqwest](https://github.com/seanmonstar/reqwest) |
| `rfd` | `0.18.0` | `MIT` | [https://github.com/PolyMeilex/rfd](https://github.com/PolyMeilex/rfd) |
| `rgb` | `0.8.53` | `MIT` | [https://github.com/kornelski/rust-rgb](https://github.com/kornelski/rust-rgb) |
| `ring` | `0.17.14` | `Apache-2.0 AND ISC` | [https://github.com/briansmith/ring](https://github.com/briansmith/ring) |
| `rustc-hash` | `2.1.5` | `Apache-2.0 OR MIT` | [https://github.com/rust-lang/rustc-hash](https://github.com/rust-lang/rustc-hash) |
| `rustc_version` | `0.4.1` | `MIT OR Apache-2.0` | [https://github.com/djc/rustc-version-rs](https://github.com/djc/rustc-version-rs) |
| `rustix` | `1.1.7` | `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | [https://github.com/bytecodealliance/rustix](https://github.com/bytecodealliance/rustix) |
| `rustls` | `0.23.49` | `Apache-2.0 OR ISC OR MIT` | [https://github.com/rustls/rustls](https://github.com/rustls/rustls) |
| `rustls-pki-types` | `1.16.0` | `MIT OR Apache-2.0` | [https://github.com/rustls/pki-types](https://github.com/rustls/pki-types) |
| `rustls-platform-verifier` | `0.7.1` | `MIT OR Apache-2.0` | [https://github.com/rustls/rustls-platform-verifier](https://github.com/rustls/rustls-platform-verifier) |
| `rustls-webpki` | `0.103.17` | `ISC` | [https://github.com/rustls/webpki](https://github.com/rustls/webpki) |
| `rustversion` | `1.0.23` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/rustversion](https://github.com/dtolnay/rustversion) |
| `ryu` | `1.0.23` | `Apache-2.0 OR BSL-1.0` | [https://github.com/dtolnay/ryu](https://github.com/dtolnay/ryu) |
| `same-file` | `1.0.6` | `Unlicense/MIT` | [https://github.com/BurntSushi/same-file](https://github.com/BurntSushi/same-file) |
| `schemars` | `0.8.22` | `MIT` | [https://github.com/GREsau/schemars](https://github.com/GREsau/schemars) |
| `schemars_derive` | `0.8.22` | `MIT` | [https://github.com/GREsau/schemars](https://github.com/GREsau/schemars) |
| `scopeguard` | `1.2.0` | `MIT OR Apache-2.0` | [https://github.com/bluss/scopeguard](https://github.com/bluss/scopeguard) |
| `security-framework` | `3.7.0` | `MIT OR Apache-2.0` | [https://github.com/kornelski/rust-security-framework](https://github.com/kornelski/rust-security-framework) |
| `security-framework-sys` | `2.17.0` | `MIT OR Apache-2.0` | [https://github.com/kornelski/rust-security-framework](https://github.com/kornelski/rust-security-framework) |
| `selectors` | `0.41.0` | `MPL-2.0` | [https://github.com/servo/stylo](https://github.com/servo/stylo) |
| `semver` | `1.0.28` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/semver](https://github.com/dtolnay/semver) |
| `serde` | `1.0.230` | `MIT OR Apache-2.0` | [https://github.com/serde-rs/serde](https://github.com/serde-rs/serde) |
| `serde-untagged` | `0.1.9` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/serde-untagged](https://github.com/dtolnay/serde-untagged) |
| `serde_core` | `1.0.230` | `MIT OR Apache-2.0` | [https://github.com/serde-rs/serde](https://github.com/serde-rs/serde) |
| `serde_derive` | `1.0.230` | `MIT OR Apache-2.0` | [https://github.com/serde-rs/serde](https://github.com/serde-rs/serde) |
| `serde_derive_internals` | `0.29.1` | `MIT OR Apache-2.0` | [https://github.com/serde-rs/serde](https://github.com/serde-rs/serde) |
| `serde_json` | `1.0.158` | `MIT OR Apache-2.0` | [https://github.com/serde-rs/json](https://github.com/serde-rs/json) |
| `serde_repr` | `0.1.21` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/serde-repr](https://github.com/dtolnay/serde-repr) |
| `serde_spanned` | `1.1.3` | `MIT OR Apache-2.0` | [https://github.com/toml-rs/toml](https://github.com/toml-rs/toml) |
| `serde_with` | `3.25.0` | `MIT OR Apache-2.0` | [https://github.com/jonasbb/serde_with/](https://github.com/jonasbb/serde_with/) |
| `serde_with_macros` | `3.25.0` | `MIT OR Apache-2.0` | [https://github.com/jonasbb/serde_with/](https://github.com/jonasbb/serde_with/) |
| `serialize-to-javascript` | `0.1.2` | `MIT OR Apache-2.0` | [https://github.com/chippers/serialize-to-javascript](https://github.com/chippers/serialize-to-javascript) |
| `serialize-to-javascript-impl` | `0.1.2` | `MIT OR Apache-2.0` | [https://github.com/chippers/serialize-to-javascript](https://github.com/chippers/serialize-to-javascript) |
| `servo_arc` | `0.5.0` | `MIT OR Apache-2.0` | [https://github.com/servo/stylo](https://github.com/servo/stylo) |
| `sha2` | `0.11.3` | `MIT OR Apache-2.0` | [https://github.com/RustCrypto/hashes](https://github.com/RustCrypto/hashes) |
| `shell-words` | `1.1.1` | `MIT/Apache-2.0` | [https://github.com/tmiasko/shell-words](https://github.com/tmiasko/shell-words) |
| `shlex` | `2.0.1` | `MIT OR Apache-2.0` | [https://github.com/comex/rust-shlex](https://github.com/comex/rust-shlex) |
| `simd-adler32` | `0.3.10` | `MIT` | [https://github.com/mcountryman/simd-adler32](https://github.com/mcountryman/simd-adler32) |
| `simdutf8` | `0.1.5` | `MIT OR Apache-2.0` | [https://github.com/rusticstuff/simdutf8](https://github.com/rusticstuff/simdutf8) |
| `siphasher` | `1.0.6` | `MIT OR Apache-2.0` | [https://github.com/jedisct1/rust-siphash](https://github.com/jedisct1/rust-siphash) |
| `sirocco` | `0.4.3` | `MIT OR Apache-2.0` | [https://github.com/srijs/sirocco](https://github.com/srijs/sirocco) |
| `slab` | `0.4.12` | `MIT` | [https://github.com/tokio-rs/slab](https://github.com/tokio-rs/slab) |
| `smallvec` | `1.16.8` | `MIT OR Apache-2.0` | [https://github.com/smallvec/smallvec](https://github.com/smallvec/smallvec) |
| `socket2` | `0.6.7` | `MIT OR Apache-2.0` | [https://github.com/rust-lang/socket2](https://github.com/rust-lang/socket2) |
| `stable_deref_trait` | `1.2.1` | `MIT OR Apache-2.0` | [https://github.com/storyyeller/stable_deref_trait](https://github.com/storyyeller/stable_deref_trait) |
| `static_vcruntime` | `3.0.0` | `MIT OR Apache-2.0 OR Zlib` | [https://github.com/ChrisDenton/static_vcruntime](https://github.com/ChrisDenton/static_vcruntime) |
| `string_cache` | `0.11.0` | `MIT OR Apache-2.0` | [https://github.com/servo/string-cache](https://github.com/servo/string-cache) |
| `string_cache_codegen` | `0.11.2` | `MIT OR Apache-2.0` | [https://github.com/servo/string-cache](https://github.com/servo/string-cache) |
| `stringprep` | `0.1.5` | `MIT/Apache-2.0` | [https://github.com/sfackler/rust-stringprep](https://github.com/sfackler/rust-stringprep) |
| `strsim` | `0.11.1` | `MIT` | [https://github.com/rapidfuzz/strsim-rs](https://github.com/rapidfuzz/strsim-rs) |
| `subtle` | `2.6.1` | `BSD-3-Clause` | [https://github.com/dalek-cryptography/subtle](https://github.com/dalek-cryptography/subtle) |
| `swift-rs` | `1.0.9` | `MIT OR Apache-2.0` | [https://github.com/Brendonovich/swift-rs](https://github.com/Brendonovich/swift-rs) |
| `syn` | `2.0.119` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/syn](https://github.com/dtolnay/syn) |
| `syn` | `3.0.14` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/syn](https://github.com/dtolnay/syn) |
| `sync_wrapper` | `1.0.3` | `Apache-2.0` | [https://github.com/Actyx/sync_wrapper](https://github.com/Actyx/sync_wrapper) |
| `synstructure` | `0.14.0` | `MIT` | [https://github.com/mystor/synstructure](https://github.com/mystor/synstructure) |
| `syntect` | `5.3.0` | `MIT` | [https://github.com/trishume/syntect](https://github.com/trishume/syntect) |
| `system-configuration` | `0.8.0` | `MIT OR Apache-2.0` | [https://github.com/mullvad/system-configuration-rs](https://github.com/mullvad/system-configuration-rs) |
| `system-configuration-sys` | `0.6.0` | `MIT OR Apache-2.0` | [https://github.com/mullvad/system-configuration-rs](https://github.com/mullvad/system-configuration-rs) |
| `tao` | `0.38.1` | `Apache-2.0` | [https://github.com/tauri-apps/tao](https://github.com/tauri-apps/tao) |
| `tar` | `0.4.47` | `MIT OR Apache-2.0` | [https://github.com/composefs/tar-rs](https://github.com/composefs/tar-rs) |
| `tauri` | `2.13.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-build` | `2.8.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-codegen` | `2.8.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-macros` | `2.8.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-plugin` | `2.8.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-plugin-dialog` | `2.9.0` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/plugins-workspace](https://github.com/tauri-apps/plugins-workspace) |
| `tauri-plugin-fs` | `2.8.0` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/plugins-workspace](https://github.com/tauri-apps/plugins-workspace) |
| `tauri-plugin-updater` | `2.14.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/plugins-workspace](https://github.com/tauri-apps/plugins-workspace) |
| `tauri-runtime` | `2.13.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-runtime-wry` | `2.14.0` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-utils` | `2.11.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) |
| `tauri-winres` | `0.3.7` | `MIT` | [https://github.com/tauri-apps/winres](https://github.com/tauri-apps/winres) |
| `tempfile` | `3.27.0` | `MIT OR Apache-2.0` | [https://github.com/Stebalien/tempfile](https://github.com/Stebalien/tempfile) |
| `tendril` | `0.5.1` | `MIT OR Apache-2.0` | [https://github.com/servo/html5ever](https://github.com/servo/html5ever) |
| `terminal_size` | `0.4.4` | `MIT OR Apache-2.0` | [https://github.com/eminence/terminal-size](https://github.com/eminence/terminal-size) |
| `thiserror` | `2.0.28` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/thiserror](https://github.com/dtolnay/thiserror) |
| `thiserror-impl` | `2.0.28` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/thiserror](https://github.com/dtolnay/thiserror) |
| `thousands` | `0.2.0` | `MIT/Apache-2.0` | [https://github.com/tov/thousands-rs](https://github.com/tov/thousands-rs) |
| `time` | `0.3.55` | `MIT OR Apache-2.0` | [https://github.com/time-rs/time](https://github.com/time-rs/time) |
| `time-core` | `0.1.9` | `MIT OR Apache-2.0` | [https://github.com/time-rs/time](https://github.com/time-rs/time) |
| `time-macros` | `0.2.32` | `MIT OR Apache-2.0` | [https://github.com/time-rs/time](https://github.com/time-rs/time) |
| `tinystr` | `0.8.5` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `tinyvec` | `1.13.3` | `Zlib OR Apache-2.0 OR MIT` | [https://github.com/Lokathor/tinyvec](https://github.com/Lokathor/tinyvec) |
| `tokio` | `1.55.1` | `MIT` | [https://github.com/tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| `tokio-rustls` | `0.26.6` | `MIT OR Apache-2.0` | [https://github.com/rustls/tokio-rustls](https://github.com/rustls/tokio-rustls) |
| `tokio-util` | `0.7.20` | `MIT` | [https://github.com/tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| `toml` | `1.2.3+spec-1.1.0` | `MIT OR Apache-2.0` | [https://github.com/toml-rs/toml](https://github.com/toml-rs/toml) |
| `toml_datetime` | `1.1.3+spec-1.1.0` | `MIT OR Apache-2.0` | [https://github.com/toml-rs/toml](https://github.com/toml-rs/toml) |
| `toml_parser` | `1.1.7+spec-1.1.0` | `MIT OR Apache-2.0` | [https://github.com/toml-rs/toml](https://github.com/toml-rs/toml) |
| `toml_writer` | `1.2.0+spec-1.1.0` | `MIT OR Apache-2.0` | [https://github.com/toml-rs/toml](https://github.com/toml-rs/toml) |
| `tower` | `0.5.3` | `MIT` | [https://github.com/tower-rs/tower](https://github.com/tower-rs/tower) |
| `tower-http` | `0.7.1` | `MIT` | [https://github.com/tower-rs/tower-http](https://github.com/tower-rs/tower-http) |
| `tower-layer` | `0.3.3` | `MIT` | [https://github.com/tower-rs/tower](https://github.com/tower-rs/tower) |
| `tower-service` | `0.3.3` | `MIT` | [https://github.com/tower-rs/tower](https://github.com/tower-rs/tower) |
| `tracing` | `0.1.45` | `MIT` | [https://github.com/tokio-rs/tracing](https://github.com/tokio-rs/tracing) |
| `tracing-core` | `0.1.37` | `MIT` | [https://github.com/tokio-rs/tracing](https://github.com/tokio-rs/tracing) |
| `tray-icon` | `0.27.0` | `MIT OR Apache-2.0` | [https://github.com/tauri-apps/tray-icon](https://github.com/tauri-apps/tray-icon) |
| `try-lock` | `0.2.5` | `MIT` | [https://github.com/seanmonstar/try-lock](https://github.com/seanmonstar/try-lock) |
| `ttf-parser` | `0.25.1` | `MIT OR Apache-2.0` | [https://github.com/harfbuzz/ttf-parser](https://github.com/harfbuzz/ttf-parser) |
| `typed-arena` | `2.0.2` | `MIT` | [https://github.com/SimonSapin/rust-typed-arena](https://github.com/SimonSapin/rust-typed-arena) |
| `typed-path` | `0.12.4` | `MIT OR Apache-2.0` | [https://github.com/chipsenkbeil/typed-path](https://github.com/chipsenkbeil/typed-path) |
| `typed-path` | `0.13.0` | `MIT OR Apache-2.0` | [https://github.com/chipsenkbeil/typed-path](https://github.com/chipsenkbeil/typed-path) |
| `typeid` | `1.0.3` | `MIT OR Apache-2.0` | [https://github.com/dtolnay/typeid](https://github.com/dtolnay/typeid) |
| `typenum` | `1.20.1` | `MIT OR Apache-2.0` | [https://github.com/paholg/typenum](https://github.com/paholg/typenum) |
| `umya-spreadsheet` | `3.1.1` | `MIT` | [https://github.com/MathNya/umya-spreadsheet](https://github.com/MathNya/umya-spreadsheet) |
| `unicode-bidi` | `0.3.18` | `MIT OR Apache-2.0` | [https://github.com/servo/unicode-bidi](https://github.com/servo/unicode-bidi) |
| `unicode-ident` | `1.0.27` | `(MIT OR Apache-2.0) AND Unicode-3.0` | [https://github.com/dtolnay/unicode-ident](https://github.com/dtolnay/unicode-ident) |
| `unicode-normalization` | `0.1.26` | `(MIT OR Apache-2.0) AND Unicode-3.0` | [https://github.com/unicode-rs/unicode-normalization](https://github.com/unicode-rs/unicode-normalization) |
| `unicode-properties` | `0.1.5` | `(MIT OR Apache-2.0) AND Unicode-3.0` | [https://github.com/unicode-rs/unicode-properties](https://github.com/unicode-rs/unicode-properties) |
| `unicode-width` | `0.2.3` | `MIT OR Apache-2.0` | [https://github.com/unicode-rs/unicode-width](https://github.com/unicode-rs/unicode-width) |
| `untrusted` | `0.9.0` | `ISC` | [https://github.com/briansmith/untrusted](https://github.com/briansmith/untrusted) |
| `url` | `2.5.9` | `MIT OR Apache-2.0` | [https://github.com/servo/rust-url](https://github.com/servo/rust-url) |
| `urlpattern` | `0.6.0` | `MIT` | [https://github.com/denoland/rust-urlpattern](https://github.com/denoland/rust-urlpattern) |
| `utf8_iter` | `1.1.0` | `Apache-2.0 OR MIT` | [https://github.com/hsivonen/utf8_iter](https://github.com/hsivonen/utf8_iter) |
| `utf8parse` | `0.2.2` | `Apache-2.0 OR MIT` | [https://github.com/alacritty/vte](https://github.com/alacritty/vte) |
| `utf_types` | `1.0.0` | `Apache-2.0 OR MIT` | [https://github.com/hsivonen/utf_types](https://github.com/hsivonen/utf_types) |
| `uuid` | `1.30.1` | `Apache-2.0 OR MIT` | [https://github.com/uuid-rs/uuid](https://github.com/uuid-rs/uuid) |
| `version_check` | `0.9.5` | `MIT/Apache-2.0` | [https://github.com/SergioBenitez/version_check](https://github.com/SergioBenitez/version_check) |
| `walkdir` | `2.5.1` | `Unlicense/MIT` | [https://github.com/BurntSushi/walkdir](https://github.com/BurntSushi/walkdir) |
| `want` | `0.3.2` | `MIT` | [https://github.com/seanmonstar/want](https://github.com/seanmonstar/want) |
| `web-time` | `1.1.0` | `MIT OR Apache-2.0` | [https://github.com/daxpedda/web-time](https://github.com/daxpedda/web-time) |
| `web_atoms` | `0.3.0` | `MIT OR Apache-2.0` | [https://github.com/servo/html5ever](https://github.com/servo/html5ever) |
| `weezl` | `0.2.1` | `MIT OR Apache-2.0` | [https://github.com/image-rs/weezl](https://github.com/image-rs/weezl) |
| `window-vibrancy` | `0.8.1` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri-plugin-vibrancy](https://github.com/tauri-apps/tauri-plugin-vibrancy) |
| `window-vibrancy` | `0.9.0` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/tauri-plugin-vibrancy](https://github.com/tauri-apps/tauri-plugin-vibrancy) |
| `winnow` | `1.0.5` | `MIT` | [https://github.com/winnow-rs/winnow](https://github.com/winnow-rs/winnow) |
| `writeable` | `0.6.4` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `wry` | `0.58.3` | `Apache-2.0 OR MIT` | [https://github.com/tauri-apps/wry](https://github.com/tauri-apps/wry) |
| `xattr` | `1.7.0` | `MIT OR Apache-2.0` | [https://github.com/Stebalien/xattr](https://github.com/Stebalien/xattr) |
| `xdg` | `3.0.0` | `Apache-2.0 OR MIT` | [https://github.com/whitequark/rust-xdg](https://github.com/whitequark/rust-xdg) |
| `yaml-rust` | `0.4.5` | `MIT/Apache-2.0` | [https://github.com/chyh1990/yaml-rust](https://github.com/chyh1990/yaml-rust) |
| `yoke` | `0.8.4` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `yoke-derive` | `0.8.4` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zerofrom` | `0.1.8` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zerofrom-derive` | `0.1.8` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zeroize` | `1.9.2` | `Apache-2.0 OR MIT` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `zeroize_derive` | `1.5.0` | `Apache-2.0 OR MIT` | [https://github.com/RustCrypto/utils](https://github.com/RustCrypto/utils) |
| `zerotrie` | `0.2.5` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zerovec` | `0.11.9` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zerovec-derive` | `0.11.7` | `Unicode-3.0` | [https://github.com/unicode-org/icu4x](https://github.com/unicode-org/icu4x) |
| `zip` | `8.6.0` | `MIT` | [https://github.com/zip-rs/zip2](https://github.com/zip-rs/zip2) |
| `zip` | `9.10.1` | `MIT` | [https://github.com/zip-rs/zip2](https://github.com/zip-rs/zip2) |
| `zlib-rs` | `0.6.10` | `Zlib` | [https://github.com/trifectatechfoundation/zlib-rs](https://github.com/trifectatechfoundation/zlib-rs) |
| `zmij` | `1.0.23` | `MIT` | [https://github.com/dtolnay/zmij](https://github.com/dtolnay/zmij) |
| `zopfli` | `0.8.4` | `Apache-2.0` | [https://github.com/zopfli-rs/zopfli](https://github.com/zopfli-rs/zopfli) |

## JavaScript / npm Dependencies (Generated from `package-lock.json`)

| Package | Version | License | Scope |
| --- | --- | --- | --- |
| `@babel/code-frame` | `7.29.20` | `MIT` | dev |
| `@babel/compat-data` | `7.29.17` | `MIT` | dev |
| `@babel/core` | `7.29.21` | `MIT` | dev |
| `@babel/generator` | `7.29.21` | `MIT` | dev |
| `@babel/helper-compilation-targets` | `7.29.17` | `MIT` | dev |
| `@babel/helper-globals` | `7.29.17` | `MIT` | dev |
| `@babel/helper-module-imports` | `7.29.17` | `MIT` | dev |
| `@babel/helper-module-transforms` | `7.29.20` | `MIT` | dev |
| `@babel/helper-plugin-utils` | `7.29.17` | `MIT` | dev |
| `@babel/helper-string-parser` | `7.29.20` | `MIT` | dev |
| `@babel/helper-validator-identifier` | `7.29.20` | `MIT` | dev |
| `@babel/helper-validator-option` | `7.29.17` | `MIT` | dev |
| `@babel/helpers` | `7.29.20` | `MIT` | dev |
| `@babel/parser` | `7.29.21` | `MIT` | dev |
| `@babel/plugin-transform-react-jsx-self` | `7.29.7` | `MIT` | dev |
| `@babel/plugin-transform-react-jsx-source` | `7.29.7` | `MIT` | dev |
| `@babel/template` | `7.29.17` | `MIT` | dev |
| `@babel/traverse` | `7.29.20` | `MIT` | dev |
| `@babel/types` | `7.29.20` | `MIT` | dev |
| `@esbuild/aix-ppc64` | `0.25.12` | `MIT` | dev |
| `@esbuild/android-arm` | `0.25.12` | `MIT` | dev |
| `@esbuild/android-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/android-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/darwin-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/darwin-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/freebsd-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/freebsd-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-arm` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-ia32` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-loong64` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-mips64el` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-ppc64` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-riscv64` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-s390x` | `0.25.12` | `MIT` | dev |
| `@esbuild/linux-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/netbsd-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/netbsd-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/openbsd-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/openbsd-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/openharmony-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/sunos-x64` | `0.25.12` | `MIT` | dev |
| `@esbuild/win32-arm64` | `0.25.12` | `MIT` | dev |
| `@esbuild/win32-ia32` | `0.25.12` | `MIT` | dev |
| `@esbuild/win32-x64` | `0.25.12` | `MIT` | dev |
| `@floating-ui/core` | `1.8.1` | `MIT` | optional |
| `@floating-ui/dom` | `1.8.1` | `MIT` | optional |
| `@floating-ui/utils` | `0.2.13` | `MIT` | optional |
| `@fontsource-variable/plus-jakarta-sans` | `6.0.2` | `OFL-1.1` | runtime |
| `@jridgewell/gen-mapping` | `0.3.13` | `MIT` | dev |
| `@jridgewell/remapping` | `2.3.5` | `MIT` | dev |
| `@jridgewell/resolve-uri` | `3.1.3` | `MIT` | dev |
| `@jridgewell/sourcemap-codec` | `1.6.0` | `MIT` | dev |
| `@jridgewell/trace-mapping` | `0.3.31` | `MIT` | dev |
| `@mermaid-js/core` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-agentflow` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-architecture` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-block` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-c4` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-class` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-cynefin` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-er` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-eventmodeling` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-flowchart` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-gantt` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-gitgraph` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-info` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-ishikawa` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-journey` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-json` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-kanban` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-mindmap` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-packet` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-pie` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-quadrant` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-radar` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-railroad` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-requirement` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-sankey` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-sequence` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-state` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-timeline` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-treemap` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-treeview` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-usecase` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-venn` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-wardley` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-xychart` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/diagram-zenuml` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/mermaid-base` | `13.0.0` | `MIT` | runtime |
| `@mermaid-js/shared` | `13.0.0` | `MIT` | runtime |
| `@napi-rs/canvas` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-android-arm64` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-darwin-arm64` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-darwin-x64` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-arm-gnueabihf` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-arm64-gnu` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-arm64-musl` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-riscv64-gnu` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-x64-gnu` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-linux-x64-musl` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-win32-arm64-msvc` | `0.1.100` | `MIT` | optional |
| `@napi-rs/canvas-win32-x64-msvc` | `0.1.100` | `MIT` | optional |
| `@pdf-lib/standard-fonts` | `1.0.0` | `MIT` | runtime |
| `@pdf-lib/upng` | `1.0.1` | `MIT` | runtime |
| `@rolldown/pluginutils` | `1.0.0-beta.27` | `MIT` | dev |
| `@rollup/rollup-android-arm-eabi` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-android-arm64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-android-x64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-darwin-arm64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-darwin-x64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-freebsd-arm64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-freebsd-x64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-arm-gnueabihf` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-arm-musleabihf` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-arm64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-arm64-musl` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-loong64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-loong64-musl` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-ppc64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-ppc64-musl` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-riscv64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-riscv64-musl` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-s390x-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-x64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-linux-x64-musl` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-openbsd-x64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-openharmony-arm64` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-win32-arm64-msvc` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-win32-ia32-msvc` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-win32-x64-gnu` | `4.71.1` | `MIT` | dev |
| `@rollup/rollup-win32-x64-msvc` | `4.71.1` | `MIT` | dev |
| `@tanstack/react-virtual` | `3.15.7` | `MIT` | runtime |
| `@tanstack/virtual-core` | `3.22.5` | `MIT` | runtime |
| `@tauri-apps/api` | `2.13.0` | `Apache-2.0 OR MIT` | runtime |
| `@tauri-apps/cli` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-darwin-arm64` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-darwin-x64` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-arm-gnueabihf` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-arm64-gnu` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-arm64-musl` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-riscv64-gnu` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-x64-gnu` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-linux-x64-musl` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-win32-arm64-msvc` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-win32-ia32-msvc` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/cli-win32-x64-msvc` | `2.13.1` | `Apache-2.0 OR MIT` | dev |
| `@tauri-apps/plugin-dialog` | `2.9.0` | `MIT OR Apache-2.0` | runtime |
| `@tiptap/core` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-blockquote` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-bold` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-bubble-menu` | `3.35.4` | `MIT` | optional |
| `@tiptap/extension-bullet-list` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-code` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-code-block` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-document` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-dropcursor` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-floating-menu` | `3.35.4` | `MIT` | optional |
| `@tiptap/extension-gapcursor` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-hard-break` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-heading` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-horizontal-rule` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-italic` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-link` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-list` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-list-item` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-list-keymap` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-ordered-list` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-paragraph` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-strike` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-table` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-text` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extension-underline` | `3.35.4` | `MIT` | runtime |
| `@tiptap/extensions` | `3.35.4` | `MIT` | runtime |
| `@tiptap/pm` | `3.35.4` | `MIT` | runtime |
| `@tiptap/react` | `3.35.4` | `MIT` | runtime |
| `@tiptap/starter-kit` | `3.35.4` | `MIT` | runtime |
| `@types/babel__core` | `7.20.5` | `MIT` | dev |
| `@types/babel__generator` | `7.27.1` | `MIT` | dev |
| `@types/babel__template` | `7.4.4` | `MIT` | dev |
| `@types/babel__traverse` | `7.28.0` | `MIT` | dev |
| `@types/dompurify` | `3.0.5` | `MIT` | dev |
| `@types/estree` | `1.0.11` | `MIT` | dev |
| `@types/katex` | `0.16.8` | `MIT` | runtime |
| `@types/react` | `19.3.4` | `MIT` | runtime |
| `@types/react-dom` | `19.3.0` | `MIT` | runtime |
| `@types/trusted-types` | `2.0.7` | `MIT` | runtime |
| `@types/use-sync-external-store` | `0.0.6` | `MIT` | runtime |
| `@vitejs/plugin-react` | `4.7.0` | `MIT` | dev |
| `baseline-browser-mapping` | `2.11.46` | `Apache-2.0` | dev |
| `browserslist` | `4.30.0` | `MIT` | dev |
| `caniuse-lite` | `1.0.30001835` | `CC-BY-4.0` | dev |
| `commander` | `15.1.0` | `MIT` | runtime |
| `convert-source-map` | `2.0.0` | `MIT` | dev |
| `csstype` | `3.2.4` | `MIT` | runtime |
| `debug` | `4.4.3` | `MIT` | dev |
| `dompurify` | `3.5.3` | `(MPL-2.0 OR Apache-2.0)` | runtime |
| `electron-to-chromium` | `1.5.517` | `ISC` | dev |
| `esbuild` | `0.25.12` | `MIT` | dev |
| `escalade` | `3.2.0` | `MIT` | dev |
| `fast-equals` | `5.4.8` | `MIT` | runtime |
| `fdir` | `6.5.0` | `MIT` | dev |
| `fsevents` | `2.3.3` | `MIT` | dev |
| `gensync` | `1.0.0-beta.2` | `MIT` | dev |
| `highlight.js` | `11.13.0` | `BSD-3-Clause` | runtime |
| `js-tokens` | `4.0.0` | `MIT` | dev |
| `jsesc` | `3.1.0` | `MIT` | dev |
| `json5` | `2.2.3` | `MIT` | dev |
| `jsonc-parser` | `3.3.1` | `MIT` | runtime |
| `katex` | `0.19.6` | `MIT` | runtime |
| `linkifyjs` | `4.4.0` | `MIT` | runtime |
| `lru-cache` | `5.1.1` | `ISC` | dev |
| `mermaid` | `13.0.0` | `MIT` | runtime |
| `ms` | `2.1.3` | `MIT` | dev |
| `nanoid` | `3.3.20` | `MIT` | dev |
| `node-releases` | `2.0.72` | `MIT` | dev |
| `orderedmap` | `2.1.1` | `MIT` | runtime |
| `pako` | `1.0.11` | `(MIT AND Zlib)` | runtime |
| `pdf-lib` | `1.17.1` | `MIT` | runtime |
| `pdfjs-dist` | `5.7.284` | `Apache-2.0` | runtime |
| `picocolors` | `1.1.1` | `ISC` | dev |
| `picomatch` | `4.0.7` | `MIT` | dev |
| `postcss` | `8.5.35` | `MIT` | dev |
| `prosemirror-changeset` | `2.5.1` | `MIT` | runtime |
| `prosemirror-commands` | `1.7.3` | `MIT` | runtime |
| `prosemirror-dropcursor` | `1.8.4` | `MIT` | runtime |
| `prosemirror-gapcursor` | `1.4.1` | `MIT` | runtime |
| `prosemirror-history` | `1.5.3` | `MIT` | runtime |
| `prosemirror-inputrules` | `1.7.0` | `MIT` | runtime |
| `prosemirror-keymap` | `1.2.3` | `MIT` | runtime |
| `prosemirror-model` | `1.26.0` | `MIT` | runtime |
| `prosemirror-schema-list` | `1.6.1` | `MIT` | runtime |
| `prosemirror-state` | `1.4.4` | `MIT` | runtime |
| `prosemirror-tables` | `1.8.5` | `MIT` | runtime |
| `prosemirror-transform` | `1.14.0` | `MIT` | runtime |
| `prosemirror-view` | `1.46.0` | `MIT` | runtime |
| `react` | `19.3.1` | `MIT` | runtime |
| `react-dom` | `19.3.1` | `MIT` | runtime |
| `react-refresh` | `0.17.0` | `MIT` | dev |
| `rollup` | `4.71.1` | `MIT` | dev |
| `rope-sequence` | `1.3.4` | `MIT` | runtime |
| `scheduler` | `0.28.0` | `MIT` | runtime |
| `semver` | `6.3.2` | `ISC` | dev |
| `source-map-js` | `1.3.0` | `BSD-3-Clause` | dev |
| `tinyglobby` | `0.2.17` | `MIT` | dev |
| `tslib` | `1.14.1` | `0BSD` | runtime |
| `typescript` | `5.9.3` | `Apache-2.0` | dev |
| `update-browserslist-db` | `1.4.1` | `MIT` | dev |
| `use-sync-external-store` | `1.7.0` | `MIT` | runtime |
| `vite` | `6.4.6` | `MIT` | dev |
| `w3c-keyname` | `2.2.8` | `MIT` | runtime |
| `yallist` | `3.1.1` | `ISC` | dev |
| `yaml` | `2.9.1` | `ISC` | runtime |
