#!/usr/bin/env bash
set -euo pipefail

usage() {
    printf '%s\n' \
        'Usage: tools/start-stm32c5-openocd.sh [--print-command] [OpenOCD arguments...]' \
        '' \
        'Uses the STM32C5 OpenOCD runtime bundled with OpenOCD Live Watch, which contains' \
        'the pending upstream STM32C5 target and STLDR flash-driver patches.' \
        '' \
        'Environment:' \
        '  OPENOCD_RUNTIME_ROOT     Optional external runtime root; overrides the bundled runtime' \
        '  CMSIS_DAP_QUIRK          enable (default), disable, or auto' \
        '  ADAPTER_SERIAL           Optional CMSIS-DAP serial number' \
        '  ADAPTER_SPEED            SWD clock in kHz; defaults to the target script value' \
        '  TRANSPORT                swd (default) or jtag' \
        '  TELNET_PORT              OpenOCD Telnet port; default 50002' \
        '  GDB_PORT                 OpenOCD GDB port; default 3333'
}

latest_path() {
    local newest=""
    local newest_mtime=-1
    local path mtime

    for path in "$@"; do
        [[ -e "$path" ]] || continue
        mtime=$(stat -c '%Y' "$path" 2>/dev/null || printf '0')
        if ((mtime > newest_mtime)); then
            newest=$path
            newest_mtime=$mtime
        fi
    done

    [[ -n "$newest" ]] && printf '%s\n' "$newest"
}

find_extracted_runtime() {
    local -a candidates=()
    local base root
    local data_home=${XDG_DATA_HOME:-"$HOME/.local/share"}

    if [[ -n ${OPENOCD_RUNTIME_ROOT:-} ]]; then
        printf '%s\n' "$OPENOCD_RUNTIME_ROOT"
        return
    fi

    shopt -s nullglob
    for base in "$data_home/openocd-live-watch"; do
        for root in "$base"/openocd-* "$base"/stm32c5-*; do
            if [[ -x "$root/bin/openocd" &&
                  -f "$root/openocd/scripts/target/stm32c5x.cfg" ]]; then
                candidates+=("$root")
            fi
        done
    done
    shopt -u nullglob

    if ((${#candidates[@]})); then
        latest_path "${candidates[@]}"
    fi
}

find_bundled_archive() {
    local script_dir extension_root
    script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
    extension_root=$(cd "$script_dir/.." && pwd)
    local archive="$extension_root/resources/openocd/linux-x64/openocd-runtime.tar.gz"
    if [[ -f "$archive" ]]; then
        printf '%s\n' "$archive"
    fi
}

extract_runtime() {
    local archive=$1
    local cache_root=${XDG_CACHE_HOME:-"$HOME/.cache"}/openocd-live-watch
    local archive_hash destination

    command -v sha256sum >/dev/null || {
        printf 'error: sha256sum is required to cache the bundled runtime\n' >&2
        return 1
    }
    command -v tar >/dev/null || {
        printf 'error: tar is required to extract the bundled runtime\n' >&2
        return 1
    }

    archive_hash=$(sha256sum "$archive" | sed 's/[[:space:]].*//')
    destination="$cache_root/openocd-linux-x64-$archive_hash"
    if [[ ! -x "$destination/bin/openocd" ||
          ! -f "$destination/openocd/scripts/target/stm32c5x.cfg" ]]; then
        printf 'Extracting bundled STM32C5 OpenOCD runtime to %s\n' "$destination" >&2
        mkdir -p "$destination"
        tar -xzf "$archive" -C "$destination" --no-same-owner
    fi
    printf '%s\n' "$destination"
}

if [[ ${1:-} == '--help' || ${1:-} == '-h' ]]; then
    usage
    exit 0
fi

if [[ -n ${OPENOCD_RUNTIME_ROOT:-} ]]; then
    runtime_root=$OPENOCD_RUNTIME_ROOT
else
    archive=$(find_bundled_archive || true)
    if [[ -n "$archive" ]]; then
        runtime_root=$(extract_runtime "$archive")
    else
        runtime_root=$(find_extracted_runtime || true)
    fi
fi

if [[ -z "$runtime_root" ]]; then
    printf '%s\n' \
        'error: bundled STM32C5 OpenOCD was not found in this extension.' \
        'Set OPENOCD_RUNTIME_ROOT' \
        'to a runtime root containing bin/openocd and openocd/scripts/target/stm32c5x.cfg.' >&2
    exit 1
fi

if [[ ! -x "$runtime_root/bin/openocd" ||
      ! -f "$runtime_root/openocd/scripts/target/stm32c5x.cfg" ]]; then
    printf 'error: invalid STM32C5 OpenOCD runtime: %s\n' "$runtime_root" >&2
    exit 1
fi

quirk=${CMSIS_DAP_QUIRK:-enable}
case "$quirk" in
    enable|disable|auto) ;;
    *)
        printf 'error: CMSIS_DAP_QUIRK must be enable, disable, or auto\n' >&2
        exit 2
        ;;
esac

transport=${TRANSPORT:-swd}
case "$transport" in
    swd|jtag) ;;
    *)
        printf 'error: TRANSPORT must be swd or jtag\n' >&2
        exit 2
        ;;
esac

telnet_port=${TELNET_PORT:-50002}
gdb_port=${GDB_PORT:-3333}
for port in "$telnet_port" "$gdb_port"; do
    [[ "$port" =~ ^[0-9]+$ ]] || {
        printf 'error: ports must be numeric\n' >&2
        exit 2
    }
done

command_line=(
    "$runtime_root/bin/openocd"
    -s "$runtime_root/openocd/scripts"
    -f interface/cmsis-dap.cfg
)

if [[ "$quirk" != auto ]]; then
    command_line+=(-c "cmsis-dap quirk $quirk")
fi

if [[ -n ${ADAPTER_SERIAL:-} ]]; then
    if [[ ! "$ADAPTER_SERIAL" =~ ^[[:graph:]]+$ ]]; then
        printf 'error: ADAPTER_SERIAL must not contain whitespace\n' >&2
        exit 2
    fi
    command_line+=(-c "adapter serial $ADAPTER_SERIAL")
fi

command_line+=(
    -c "transport select $transport"
    -f target/stm32c5x.cfg
    -c "telnet port $telnet_port"
    -c "gdb port $gdb_port"
)

if [[ -n ${ADAPTER_SPEED:-} ]]; then
    [[ "$ADAPTER_SPEED" =~ ^[0-9]+$ ]] || {
        printf 'error: ADAPTER_SPEED must be numeric (kHz)\n' >&2
        exit 2
    }
    command_line+=(-c "adapter speed $ADAPTER_SPEED")
fi

if [[ ${1:-} == '--print-command' ]]; then
    shift
    printf '%q ' "${command_line[@]}" "$@"
    printf '\n'
    exit 0
fi

version=$("${command_line[0]}" --version 2>&1 | sed -n '1p')
printf 'OpenOCD runtime: %s\n%s\nSTM32C542: target/stm32c5x.cfg; Telnet port %s\n' \
    "$runtime_root" "$version" "$telnet_port" >&2

exec "${command_line[@]}" "$@"
