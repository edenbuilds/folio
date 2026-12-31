#!/usr/bin/env bash
set -euo pipefail

# Reproducible local macOS benchmark runner for Folio and installed comparison apps.
# Never installs commercial apps automatically.
# Includes WebKit/helper subprocess RSS when measuring an app process tree.

REPS="${REPS:-5}"
OUT_JSON="${1:-dist-release/benchmark-results.json}"
DOC_PATH="${2:-}"

mkdir -p "$(dirname "$OUT_JSON")"

HW_MODEL="$(sysctl -n hw.model 2>/dev/null || echo unknown)"
CPU_BRAND="$(sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -m)"
RAM_BYTES="$(sysctl -n hw.memsize 2>/dev/null || echo 0)"
MACOS_VER="$(sw_vers -productVersion)"
MACOS_BUILD="$(sw_vers -buildVersion)"
ARCH="$(uname -m)"

python3 - "$REPS" "$OUT_JSON" "$DOC_PATH" "$HW_MODEL" "$CPU_BRAND" "$RAM_BYTES" "$MACOS_VER" "$MACOS_BUILD" "$ARCH" <<'PY'
import json, os, pathlib, plistlib, statistics, subprocess, sys, time

reps = int(sys.argv[1])
out_path = pathlib.Path(sys.argv[2])
doc_path = sys.argv[3]
hw_model, cpu_brand, ram_bytes, macos_ver, macos_build, arch = sys.argv[4:]

APPS = [
    ("Folio", "/Applications/Folio.app"),
    ("Microsoft Word", "/Applications/Microsoft Word.app"),
    ("Microsoft Excel", "/Applications/Microsoft Excel.app"),
    ("LibreOffice", "/Applications/LibreOffice.app"),
    ("Visual Studio Code", "/Applications/Visual Studio Code.app"),
    ("Apple Preview", "/System/Applications/Preview.app"),
]

def read_app_meta(app_path):
    p = pathlib.Path(app_path)
    if not p.exists():
        return None
    plist_path = p / "Contents" / "Info.plist"
    version = "unknown"
    bundle_id = "unknown"
    executable = None
    if plist_path.exists():
        with open(plist_path, "rb") as f:
            pl = plistlib.load(f)
        version = str(pl.get("CFBundleShortVersionString", "unknown"))
        bundle_id = str(pl.get("CFBundleIdentifier", "unknown"))
        executable = pl.get("CFBundleExecutable")
    installed_bytes = int(subprocess.check_output(["du", "-sk", str(p)]).split()[0]) * 1024
    main_exec_bytes = None
    if executable:
        ep = p / "Contents" / "MacOS" / executable
        if ep.exists():
            main_exec_bytes = ep.stat().st_size
    return {
        "path": str(p),
        "version": version,
        "bundle_id": bundle_id,
        "installed_bytes": installed_bytes,
        "main_executable_bytes": main_exec_bytes,
    }

def process_tree_rss_bytes(match_substr):
    # Sums RSS (in KiB) of matching app executable and related helper/WebKit processes.
    out = subprocess.check_output(["ps", "-axo", "pid,rss,command"], text=True)
    total_kb = 0
    for line in out.splitlines()[1:]:
        if match_substr in line:
            parts = line.strip().split(None, 2)
            if len(parts) >= 2 and parts[1].isdigit():
                total_kb += int(parts[1])
    return total_kb * 1024

results = {
    "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "environment": {
        "hardware_model": hw_model,
        "cpu": cpu_brand,
        "ram_bytes": int(ram_bytes),
        "macos_version": macos_ver,
        "macos_build": macos_build,
        "arch": arch,
    },
    "methodology": {
        "repetitions": reps,
        "document_path": doc_path or None,
        "document_bytes": pathlib.Path(doc_path).stat().st_size if doc_path and pathlib.Path(doc_path).exists() else None,
        "process_inclusion": "Main app bundle path plus subprocesses matching bundle name (includes WebKit helpers when applicable)",
        "cold_vs_warm": "Cold launch timing quits app before each launch; disk cache purge is NOT performed without sudo",
    },
    "apps": [],
}

for name, path in APPS:
    meta = read_app_meta(path)
    if meta is None:
        results["apps"].append({"name": name, "installed": False})
        continue
    entry = {"name": name, "installed": True, **meta, "measurements": "static-only (pass DOC_PATH and run interactively to measure launch/RSS)"}
    if doc_path and pathlib.Path(doc_path).exists() and name in ("Folio", "Apple Preview"):
        # Measure process-tree idle RSS only when explicitly launched with a document
        subprocess.run(["osascript", "-e", f'tell application "{name}" to quit'], stderr=subprocess.DEVNULL, check=False)
        time.sleep(1.0)
        times_ms = []
        rss_samples = []
        for _ in range(reps):
            t0 = time.perf_counter()
            subprocess.run(["open", "-a", path, doc_path], check=False)
            time.sleep(2.0)
            elapsed_ms = (time.perf_counter() - t0 - 2.0) * 1000.0
            times_ms.append(max(0.0, elapsed_ms))
            rss_samples.append(process_tree_rss_bytes(pathlib.Path(path).name))
            subprocess.run(["osascript", "-e", f'tell application "{name}" to quit'], stderr=subprocess.DEVNULL, check=False)
            time.sleep(1.0)
        entry["measurements"] = {
            "mode": "cold-app-quit-no-disk-purge",
            "launch_dispatch_ms_median": round(statistics.median(times_ms), 1),
            "launch_dispatch_ms_samples": [round(x, 1) for x in times_ms],
            "idle_rss_bytes_median": int(statistics.median(rss_samples)),
            "idle_rss_bytes_samples": rss_samples,
            "note": "time-to-first-usable-document requires app-side instrumentation hook",
        }
    results["apps"].append(entry)

out_path.write_text(json.dumps(results, indent=2) + "\n")
print(f"Wrote benchmark JSON to {out_path}")
PY
