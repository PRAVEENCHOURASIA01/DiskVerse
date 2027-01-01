#!/usr/bin/env bash
# DiskVerse installer for macOS and Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/PRAVEENCHOURASIA01/DiskVerse/main/install.sh | bash
#
# macOS: installs DiskVerse.app into /Applications (or ~/Applications if that isn't writable).
# Linux: installs the .deb with apt when available (asks for sudo); otherwise installs the
#        AppImage to ~/.local/bin/diskverse and adds a desktop menu entry. No sudo needed.
#
# Set DISKVERSE_VERSION=v0.1.0 to install a specific release instead of the latest.
# Set DISKVERSE_APPIMAGE=1 on Linux to always use the AppImage.
set -euo pipefail

REPO="PRAVEENCHOURASIA01/DiskVerse"
if [ -n "${DISKVERSE_VERSION:-}" ]; then
  BASE="https://github.com/$REPO/releases/download/$DISKVERSE_VERSION"
else
  BASE="https://github.com/$REPO/releases/latest/download"
fi

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "'$1' is required but not installed."; }

need curl
TMP="$(mktemp -d)"
cleanup() {
  if [ -n "${MNT:-}" ]; then hdiutil detach "$MNT" -quiet >/dev/null 2>&1 || true; rmdir "$MNT" 2>/dev/null || true; fi
  rm -rf "$TMP"
}
trap cleanup EXIT

download() { # url dest
  say "Downloading $(basename "$2")…"
  curl -fL --progress-bar -o "$TMP/payload" "$1" || fail "Download failed: $1
Is there a published release yet? See https://github.com/$REPO/releases"
  if [ "${DISKVERSE_VERSION:-}" = v0.1.0 ]; then
    # The first release predates SHA256SUMS. Pin its verified asset digests.
    case "${1##*/}" in
      DiskVerse-macOS.dmg) expected=87a28388d0bffb0ad3e1c51db49d96addbe737b452c3c1361aa15990cbcbd16f ;;
      DiskVerse-Linux.AppImage) expected=1f1a29f8dd8ff5852bb1272f45dd7e5c0edff3c0b228f35ecb82ea8a250e88a9 ;;
      DiskVerse-Linux.deb) expected=7705bc9bfbf20debf43a4bb319185fc07fe15b11f75f1c458b28937e9c14abdb ;;
      *) fail "Unexpected package" ;;
    esac
  else
    curl -fsSL "$BASE/SHA256SUMS" -o "$TMP/checksums" || fail "No checksums. Choose a current installer from GitHub Releases."
    expected=$(awk -v name="${1##*/}" '$2 == name {print $1}' "$TMP/checksums")
  fi
  if command -v sha256sum >/dev/null; then actual=$(sha256sum "$TMP/payload"); else actual=$(shasum -a 256 "$TMP/payload"); fi
  [ "${actual%% *}" = "$expected" ] || fail "Checksum mismatch. No install was attempted."
  mv "$TMP/payload" "$2"
}

install_macos() {
  need hdiutil
  download "$BASE/DiskVerse-macOS.dmg" "$TMP/DiskVerse.dmg"

  say "Mounting disk image…"
  MNT="$(mktemp -d /tmp/diskverse-dmg.XXXXXX)"
  hdiutil attach "$TMP/DiskVerse.dmg" -nobrowse -readonly -quiet -mountpoint "$MNT"
  [ -d "$MNT/DiskVerse.app" ] || fail "DiskVerse.app not found in the disk image."

  DEST="/Applications"
  [ -w "$DEST" ] || DEST="$HOME/Applications"
  mkdir -p "$DEST"

  if [ -e "$DEST/DiskVerse.app" ] || [ -L "$DEST/DiskVerse.app" ]; then
    fail "Quit DiskVerse and replace it manually from the official DMG. No files changed."
  fi
  codesign --verify --deep --strict "$MNT/DiskVerse.app" || fail "Bundle verification failed."
  ditto "$MNT/DiskVerse.app" "$DEST/DiskVerse.app"
  say "Installed. Open DiskVerse from Applications. Start with one folder."

}

install_linux() {
  case "$(uname -m)" in
    x86_64|amd64) ;;
    *) fail "Prebuilt Linux packages are x86_64 only. Build from source: https://github.com/$REPO#building-from-source" ;;
  esac

  if [ "${DISKVERSE_APPIMAGE:-0}" != "1" ] && command -v apt-get >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
    download "$BASE/DiskVerse-Linux.deb" "$TMP/diskverse.deb"
    chmod 755 "$TMP"
    chmod 644 "$TMP/diskverse.deb"
    say "Installing the .deb package (sudo may ask for your password)…"
    sudo apt-get install -y "$TMP/diskverse.deb"
    say "Done! Launch DiskVerse from your app menu."
    return
  fi

  BIN="$HOME/.local/bin"
  APPS="$HOME/.local/share/applications"
  ICONS="$HOME/.local/share/icons/hicolor/256x256/apps"
  mkdir -p "$BIN" "$APPS" "$ICONS"
  download "$BASE/DiskVerse-Linux.AppImage" "$BIN/diskverse"
  chmod +x "$BIN/diskverse"

  # Pull the icon out of the AppImage for the menu entry (best effort).
  ( cd "$TMP" && "$BIN/diskverse" --appimage-extract '*.png' >/dev/null 2>&1 \
      && icon="$(ls -S squashfs-root/*.png squashfs-root/usr/share/icons/hicolor/*/apps/*.png 2>/dev/null | head -n1)" \
      && [ -n "$icon" ] && cp "$icon" "$ICONS/diskverse.png" ) || true

  cat > "$APPS/diskverse.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=DiskVerse
Comment=3D cosmic disk analyzer & smart cleanup
Exec="$BIN/diskverse"
Icon=diskverse
Categories=Utility;System;
Terminal=false
EOF
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS" >/dev/null 2>&1 || true

  say "Done! DiskVerse is installed at $BIN/diskverse and in your app menu."
  case ":$PATH:" in *":$BIN:"*) ;; *) echo "    Add $BIN to your PATH to run 'diskverse' from a terminal." ;; esac
  echo "    If it fails to start, install FUSE 2 (libfuse2t64 on Ubuntu 24.04, libfuse2 on older Ubuntu or fuse-libs on Fedora)."
}

case "$(uname -s)" in
  Darwin) install_macos ;;
  Linux)  install_linux ;;
  *) fail "Unsupported OS. On Windows, run in PowerShell:  irm https://raw.githubusercontent.com/$REPO/main/install.ps1 | iex" ;;
esac
