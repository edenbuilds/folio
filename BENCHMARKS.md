# Folio Benchmarks

## Host Environment (Measured 2026-12-31)
- Hardware: Apple M5 (`Mac17,2`), 24 GiB RAM, `arm64`
- OS: macOS `26.6.2` (`25G83`)

## Static Reference Measurements (Local Machine Only)

Measured with `du -sh`, `ls -lh`, and `defaults read .../Info.plist CFBundleShortVersionString`. Folio is an `arm64` single-arch release build (`--no-default-features --features mas`); universal (`arm64` + `x86_64`) will be larger once built with both slices. Cold-start and process-tree RSS timings remain `TBD`.

| Application | Installed Version | Cold start | Idle RSS (process tree) | Installed size | Main executable |
|-------------|-------------------|-----------:|------------------------:|---------------:|----------------:|
| Folio (`arm64`, `mas` build) | `0.1.0` | TBD | TBD | `6.7M` (`6.75 MiB`) | `6.6M` |
| Apple Preview | `11.0` | TBD | TBD | `7.6 MiB` | `6.3 MiB` |
| Microsoft Excel | `16.33` | TBD | TBD | `1.74 GiB` | `80.0 MiB` |
| Microsoft Word | `16.33` | TBD | TBD | `2.08 GiB` | `38.6 MiB` |
| LibreOffice | not installed | TBD | TBD | TBD | TBD |
| Visual Studio Code | not installed | TBD | TBD | TBD | TBD |

Compressed DMG download size (Folio): TBD

## How to Reproduce

```bash
./scripts/benchmarks/run-benchmarks.sh dist-release/benchmark-results.json /path/to/synthetic-sample.pdf
python3 ./scripts/benchmarks/render-table.py dist-release/benchmark-results.json
```

Methodology notes:
- Do not install commercial comparison apps solely for benchmarking without permission.
- Process-tree RSS sums the main binary and matching helper/WebKit subprocesses.
- Report hardware, macOS version, architecture, repetition count (`REPS=5`), median, and raw samples.
