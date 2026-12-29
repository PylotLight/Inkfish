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
version=0.0.23
digest=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355

need_blood() {
    if [[ ! -x "$blood" || "$("$blood" -V)" != "blood $version ("* ]]; then
        echo "Run bash build.sh bootstrap to provision Blood $version locally." >&2
        exit 1
    fi
}

# Locked `ui` package root in the user cache (same mechanism as Surffish's
# lab.sh): native sources include its headers as "mac/ui_abi.h".
# Sets $ui_dir; empty when Blood is missing or packages are unfetched.
ui_pkg() {
    ui_dir=""
    [[ -x "$blood" ]] || return 0
    ui_dir="$("$blood" pkg info ui --json 2>/dev/null | sed -n 's/.*"cache_path":"\([^"]*\)".*/\1/p')"
}

# Point BLOOD_CC at the project compiler wrapper so every blood invocation
# that compiles native sources resolves "mac/ui_abi.h" via INKFISH_UI_PKG.
blood_cc_setup() {
    install -m 755 "$project/tools/compiler.sh" "$out/inkfish-cc"
    ui_pkg
    export BLOOD_CC="$out/inkfish-cc" INKFISH_UI_PKG="$ui_dir"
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
        grep -q 'commit: "f3fc22cb0beab5bef698feaf274a7d472deb61af"' "$project/package.lock" \
            || { echo "audit: lock predates the v0.0.23 release commit" >&2; exit 1; }
        (cd "$project/vendor/fishkit-ui" && shasum -a 256 -c "$project/tools/vendor-digests.txt")
        echo "audit ok"
        ;;
    build|perf|dist)
        # I1 adds the first entry/main package, app bundle and perf marks;
        # dist comes with I6. Keep the Surffish runner interface complete.
        echo "${1}: deferred (I0 gate is bootstrap + check + test + audit)"
        ;;
    *)
        echo "Usage: bash build.sh {bootstrap|doctor|check|test|audit|build|perf|dist}" >&2
        exit 1
        ;;
esac
