#!/bin/bash
# Project-local Apple compiler driver (BLOOD_CC, set up by build.sh).
# Adapted from Surffish poc/fishkit/tools/compiler.sh:
# - Adds the locked ui package root as -I on compile invocations: native
#   sources include its headers as "mac/ui_abi.h" / "mac/ui_types.h", and
#   blood adds -I for a package's own C sources but not for dependencies'.
#   build.sh resolves the root (`blood pkg info ui`) into INKFISH_UI_PKG.
#   The flag must land before blood's `--` separator, after which clang
#   treats args as input files.
# - Emits a link map for the Inkfish app link when INKFISH_LINK_MAP is set.
# - Logs invocations when INKFISH_CC_LOG is set.
set -euo pipefail
args=("$@")
if [[ -n "${INKFISH_UI_PKG:-}" ]]; then
    needs_inc=0
    for ((i = 0; i < ${#args[@]}; i++)); do
        if [[ ${args[i]} == -c || ${args[i]} == -E ]]; then
            needs_inc=1
            break
        fi
    done
    if [[ $needs_inc == 1 ]]; then
        new_args=()
        inserted=0
        for ((i = 0; i < ${#args[@]}; i++)); do
            if [[ $inserted == 0 && ${args[i]} == -- ]]; then
                new_args+=("-I$INKFISH_UI_PKG")
                inserted=1
            fi
            new_args+=("${args[i]}")
        done
        if [[ $inserted == 0 ]]; then
            new_args+=("-I$INKFISH_UI_PKG")
        fi
        args=("${new_args[@]}")
    fi
fi
for ((i = 0; i < ${#args[@]}; i++)); do
    # Blood links into a .b2-link temp dir under MacOS/ before renaming the
    # result to the final -o path, so match the temp path too.
    if [[ -n "${INKFISH_LINK_MAP:-}" && ${args[i]} == -o && ${args[i+1]:-} == *MacOS*Inkfish* ]]; then
        args+=(-Xlinker -map -Xlinker "$INKFISH_LINK_MAP")
        break
    fi
done
if [[ -n "${INKFISH_CC_LOG:-}" ]]; then
    printf '%q ' "${args[@]}" >> "$INKFISH_CC_LOG"
    printf '\n' >> "$INKFISH_CC_LOG"
fi
exec /usr/bin/clang "${args[@]}"
