#!/bin/sh
# Installs the DUCCS command line: one program that is the command line, the terminal chat, the
# MCP server and the app in your browser. The desktop app is a separate download.
#
#   curl -fsSL https://raw.githubusercontent.com/yurifrl/duccs/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/yurifrl/duccs/main/install.sh | sh -s -- --nightly
#
# Each build is kept in ~/.local/lib/ducc/releases, and ~/.local/bin/ducc runs the one that
# ~/.local/lib/ducc/current names. `ducc update install` adds the next build the same way. To
# remove DUCCS, delete ~/.local/lib/ducc and ~/.local/bin/ducc. DUCC_INSTALL and DUCC_BIN name
# other folders.
set -eu

releases="https://github.com/yurifrl/duccs/releases"
channel=stable
for arg in "$@"; do
  case "$arg" in
    --nightly) channel=nightly ;;
    --stable) channel=stable ;;
    *) echo "install.sh: unknown option $arg. Use --nightly for builds of main." >&2; exit 2 ;;
  esac
done

case "$(uname -s)" in
  Darwin) os=macos ;;
  Linux) os=linux ;;
  *) echo "The command line is built for macOS and Linux. On Windows, use the desktop installer: $releases/latest" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch=arm64 ;;
  x86_64 | amd64) arch=x64 ;;
  *) echo "No build is made for $(uname -m)." >&2; exit 1 ;;
esac
if [ -e /etc/NIXOS ]; then
  echo "NixOS does not run this build as it is. Install it from the flake instead:" >&2
  echo "  nix profile install github:yurifrl/duccs#ducc" >&2
  exit 1
fi

file="ducc-$os-$arch.tar.gz"
if [ "$channel" = nightly ]; then from="$releases/download/nightly"; else from="$releases/latest/download"; fi
root="${DUCC_INSTALL:-$HOME/.local/lib/ducc}"
bin="${DUCC_BIN:-$HOME/.local/bin}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT INT TERM

echo "Downloading $file from the $channel channel"
curl -fL --progress-bar -o "$work/$file" "$from/$file"
curl -fsSL -o "$work/SHA256SUMS" "$from/SHA256SUMS"

expected="$(awk -v name="$file" '$2 == name { print $1 }' "$work/SHA256SUMS")"
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$work/$file" | awk '{ print $1 }')"
else
  actual="$(shasum -a 256 "$work/$file" | awk '{ print $1 }')"
fi
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "The download does not match its checksum. Nothing was installed." >&2
  exit 1
fi

# The archive holds one folder, named by the build inside it.
id="$(tar -tzf "$work/$file" | head -n 1 | cut -d/ -f1)"
mkdir -p "$root/releases" "$bin"
tar -xzf "$work/$file" -C "$root/releases"
rm -f "$root/current"
ln -s "releases/$id" "$root/current"
ln -sf "$root/current/ducc" "$bin/ducc"

echo "DUCCS $(cat "$root/current/VERSION") is installed: $bin/ducc"
case ":$PATH:" in
  *":$bin:"*) ;;
  *) echo "$bin is not on your PATH. Add it, or run $bin/ducc." ;;
esac
echo "Open the app in your browser with: ducc web"
