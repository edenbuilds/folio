#!/usr/bin/env python3
"""Render a factual Markdown benchmark table from run-benchmarks.sh JSON output."""
import json
import sys
from pathlib import Path

def fmt_bytes(b):
    if b is None:
        return "TBD"
    if b >= 1024 ** 3:
        return f"{b / (1024 ** 3):.2f} GiB"
    if b >= 1024 ** 2:
        return f"{b / (1024 ** 2):.1f} MiB"
    return f"{b / 1024:.0f} KiB"

def main():
    if len(sys.argv) < 2:
        print("Usage: render-table.py <benchmark-results.json>", file=sys.stderr)
        sys.exit(2)
    data = json.loads(Path(sys.argv[1]).read_text())
    env = data["environment"]
    print(f"Environment: {env['hardware_model']} ({env['cpu']}, {fmt_bytes(env['ram_bytes'])}), macOS {env['macos_version']} ({env['macos_build']}), {env['arch']}\n")
    print("| Application | Version | Cold start | Idle RSS (process tree) | Installed size | Main executable |")
    print("|-------------|---------|-----------:|------------------------:|---------------:|----------------:|")
    for app in data["apps"]:
        if not app.get("installed"):
            print(f"| {app['name']} | not installed | TBD | TBD | TBD | TBD |")
            continue
        m = app.get("measurements")
        if isinstance(m, dict):
            cold = f"{m['launch_dispatch_ms_median']} ms"
            rss = fmt_bytes(m["idle_rss_bytes_median"])
        else:
            cold = "TBD"
            rss = "TBD"
        print(
            f"| {app['name']} | {app.get('version', 'unknown')} | {cold} | {rss} | "
            f"{fmt_bytes(app.get('installed_bytes'))} | {fmt_bytes(app.get('main_executable_bytes'))} |"
        )

if __name__ == "__main__":
    main()
