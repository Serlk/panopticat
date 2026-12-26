#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
name=panopticat-desktop
bin="$HOME/.local/bin/$name"
desktop="$HOME/.local/share/applications/$name.desktop"
icon="$HOME/.local/share/icons/hicolor/scalable/apps/$name.svg"
auto="$HOME/.config/autostart/$name.desktop"
case "${1:-}" in
  build)
    (cd src-tauri && cargo build --release --locked)
    ;;
  install)
    case "$HOME" in *[!a-zA-Z0-9_./-]*) echo 'Nonstandard home path. Use the packaged desktop entry.' >&2; exit 1;; esac
    for target in "$bin" "$desktop" "$icon"; do
        [ ! -L "$target" ] || exit 1
        if [ -e "$target" ]; then
            cp -p "$target" "$target.prev.$(date +%s)"
        fi
    done
    install -Dm700 "src-tauri/target/release/$name" "$bin"
    install -Dm600 src-tauri/icons/icon.svg "$icon"
    mkdir -p "$(dirname "$desktop")"
    # Preserve the user's explicit Pyprland launcher on upgrades only.
    entry="$bin"
    show="$HOME/.local/bin/panopticat-show"
    if [ -f "$desktop" ] && [ -f "$show" ] && [ -x "$show" ] && [ ! -L "$show" ] &&
        grep -Fqx "Exec=$show" "$desktop"; then
        entry="$show"
    fi
    cat > "$desktop" <<END
[Desktop Entry]
Type=Application
Name=Panopticat
Comment=Local Agent Control Center
Exec=$entry
Icon=$icon
StartupWMClass=panopticat-desktop
Terminal=false
Categories=Development;
END
    ;;
  autostart)
    [ ! -e "$auto" ] && [ ! -L "$auto" ] || exit 1
    install -Dm600 "$desktop" "$auto"
    ;;
  no-autostart)
    if [ -f "$auto" ]; then mv "$auto" "$auto.disabled.$(date +%s)"; fi
    ;;
  uninstall)
    archive="$HOME/.local/state/panopticat-archives/desktop-$(date +%s)"
    mkdir -p "$archive"
    for target in "$bin" "$desktop" "$icon" "$auto"; do
        if [ -f "$target" ]; then
            mv "$target" "$archive/$(basename "$(dirname "$target")")-$(basename "$target")"
        fi
    done
    echo "$archive"
    ;;
  *) echo 'usage: ./desktop.sh build|install|autostart|no-autostart|uninstall' >&2; exit 2;;
esac
