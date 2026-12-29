#!/bin/bash
# Inkfish Blood workspace runner — I0 scaffold.
# Mirrors Surffish poc/fishkit/lab.sh: checksum-pinned toolchain bootstrap,
# locked package fetch, local check/test, audit, and the future
# build/perf/dist targets. Run from anywhere; local tools and artifacts stay
# in out/ (gitignored via the repo-root `out` pattern).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
out="$PWD/out"
project="$PWD"
blood="$out/blood/blood"
version=0.0.26
digest=d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028

need_blood() {
    if [[ ! -x "$blood" || "$("$blood" -V)" != "blood $version ("* ]]; then
        echo "Run bash build.sh bootstrap to provision Blood $version locally." >&2
        exit 1
    fi
}

# Locked `ui` package root in the user cache (same mechanism as Surffish's
# lab.sh): native sources include its headers as "mac/ui_abi.h".
# Blood 0.0.26 reads locked packages from <cache>/v1/pkgs/<hash>/ (no repo
# .blood/) and prunes idle entries; parallel verify can leave an entry
# half-materialised, so when the headers are missing the stale entry
# directory is dropped and `pkg fetch` re-extracts it once.
# Sets $ui_dir; empty when Blood is missing or packages are unfetched.
ui_pkg() {
    ui_dir=""
    [[ -x "$blood" ]] || return 0
    local info hash
    info="$("$blood" pkg info ui --json 2>/dev/null)"
    ui_dir="$(printf '%s' "$info" | sed -n 's/.*"cache_path":"\([^"]*\)".*/\1/p')"
    if [[ -z "$ui_dir" || ! -f "$ui_dir/mac/ui_abi.h" || ! -f "$ui_dir/mac/ui_types.h" ]]; then
        hash="$(printf '%s' "$info" | sed -n 's/.*"hash":"blake3:\([0-9a-f]*\)".*/\1/p')"
        [[ -n "$hash" ]] && rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/blood/v1/pkgs/$hash"
        "$blood" pkg fetch >/dev/null 2>&1 || true
        ui_dir="$("$blood" pkg info ui --json 2>/dev/null | sed -n 's/.*"cache_path":"\([^"]*\)".*/\1/p')"
    fi
}

# Point BLOOD_CC at the project compiler wrapper so every blood invocation
# that compiles native sources resolves "mac/ui_abi.h" via INKFISH_UI_PKG.
blood_cc_setup() {
    install -m 755 "$project/tools/compiler.sh" "$out/inkfish-cc"
    ui_pkg
    export BLOOD_CC="$out/inkfish-cc" INKFISH_UI_PKG="$ui_dir"
}

# Minimal .app Info.plist so the built binary launches as a real macOS app
# (own dock presence, not a bare terminal process).
write_plist() {
    local plist="$1" name="$2" id="$3" ver="$4"
    cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>${name}</string>
    <key>CFBundleDisplayName</key><string>${name}</string>
    <key>CFBundleIdentifier</key><string>${id}</string>
    <key>CFBundleExecutable</key><string>${name}</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>${ver}</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>LSMinimumSystemVersion</key><string>14.0</string>
    <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
}

case "${1:-}" in
    bootstrap)
        if [[ "${2:-}" == "--force" || ! -x "$blood" || "$("$blood" -V 2>/dev/null)" != "blood $version ("* ]]; then
            tmp=$(mktemp -d "$out/toolchain.XXXXXX")
            trap 'rm -rf "$tmp"' EXIT
            downloaded=0
            for i in 1 2 3 4 5; do
                if curl -fLsS --max-time 180 \
                    "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-macos-arm64.tar.gz" \
                    -o "$tmp/blood.tgz"; then
                    downloaded=1
                    break
                fi
                echo "Blood download failed (try $i), retrying" >&2
                sleep $((i * 5))
            done
            if [[ "$downloaded" -ne 1 ]]; then
                echo "Failed to download Blood $version after 5 attempts." >&2
                exit 1
            fi
            echo "$digest  $tmp/blood.tgz" | shasum -a 256 -c -
            rm -rf "$out/blood"
            mkdir -p "$out/blood"
            tar -xzf "$tmp/blood.tgz" -C "$out/blood"
            need_blood
        fi
        "$blood" -V
        # First run only: resolve the manifests into package.lock (checked in
        # afterwards). Later runs fetch from the lock.
        if [[ ! -f "$project/package.lock" ]]; then
            "$blood" pkg lock
        fi
        fetched=0
        for i in 1 2 3; do
            if "$blood" pkg fetch; then
                fetched=1
                break
            fi
            echo "Blood pkg fetch failed (try $i), retrying" >&2
            sleep $((i * 5))
        done
        if [[ "$fetched" -ne 1 ]]; then
            echo "Failed to fetch locked Blood packages after 3 attempts." >&2
            exit 1
        fi
        ;;
    doctor)
        uname -m
        sw_vers
        xcrun --show-sdk-version
        xcrun --find clang
        xcrun clang --version | head -1
        need_blood
        "$blood" -V
        ;;
    check)
        need_blood
        blood_cc_setup
        "$blood" check
        ;;
    test)
        need_blood
        blood_cc_setup
        "$blood" test
        ;;
    audit)
        # I0 audit: toolchain version, lock origin and vendored-kit digests.
        need_blood
        "$blood" -V | grep -q "^blood $version (" || { echo "audit: toolchain mismatch" >&2; exit 1; }
        grep -q 'commit: "5e39bf1df33b6f948a10ad29dc8060682bf0233d"' "$project/package.lock" \
            || { echo "audit: lock predates the v0.0.26 release commit" >&2; exit 1; }
        (cd "$project/vendor/fishkit-ui" && shasum -a 256 -c "$project/tools/vendor-digests.txt")
        echo "audit ok"
        ;;
    build)
        # L1: compile + link the Mac workbench app over the shared workspace.
        # `blood build` in the member package resolves the workspace's path deps
        # (inkfish_core, vendored fishkit-ui) and the ui native host via BLOOD_CC.
        need_blood
        blood_cc_setup
        mkdir -p "$out/Inkfish.app/Contents/MacOS"
        (cd "$project/apps/mac" && "$blood" check && "$blood" build --release \
            -o "$out/Inkfish.app/Contents/MacOS/Inkfish")
        write_plist "$out/Inkfish.app/Contents/Info.plist" "Inkfish" "com.pylotlight.inkfish" "0.1.0"
        echo "$out/Inkfish.app/Contents/MacOS/Inkfish"
        ;;
    perf|dist)
        # Perf marks arrive with L3; dist comes with I6.
        echo "${1}: deferred (L1 gate is bootstrap + check + test + audit + build)"
        ;;
    *)
        echo "Usage: bash build.sh {bootstrap|doctor|check|test|audit|build|perf|dist}" >&2
        exit 1
        ;;
esac
