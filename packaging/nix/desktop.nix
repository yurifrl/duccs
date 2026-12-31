# The desktop app, from the deb a release publishes. `src` is that deb.
{ lib, stdenvNoCC, dpkg, buildFHSEnv, callPackage, version, src }:
let
  runtime = callPackage ./desktop-runtime.nix { };

  # The deb's `usr` tree as it is. The shell finds its core at `../share/ducc/core` from
  # its own program, so the two must stay where the deb put them.
  files = stdenvNoCC.mkDerivation {
    pname = "ducc-desktop-files";
    inherit version src;
    nativeBuildInputs = [ dpkg ];
    dontUnpack = true;
    installPhase = ''
      runHook preInstall
      dpkg-deb -x "$src" deb
      mv deb/usr "$out"
      runHook postInstall
    '';
    # No fixup at all: stripping or patchelf corrupts a program Bun compiled (it
    # segfaults on arm64), and the core is checked against the hashes of its files.
    dontFixup = true;
  };
in
buildFHSEnv {
  pname = "ducc-desktop";
  inherit version;

  # Unpatched programs look for their loader and libraries in the usual places.
  targetPkgs = _: [ files ] ++ runtime.libraries;
  profile = runtime.environment;
  runScript = "duck-desktop";

  # The core is shared with the command line and outlives the window that started it.
  dieWithParent = false;

  extraInstallCommands = ''
    mkdir -p "$out/share"
    cp -r ${files}/share/applications ${files}/share/icons "$out/share/"
    chmod -R u+w "$out/share/applications"
    sed -i "s|^Exec=duck-desktop|Exec=$out/bin/ducc-desktop|" "$out"/share/applications/*.desktop
    grep -q "^Exec=$out/bin/ducc-desktop" "$out"/share/applications/*.desktop
  '';

  meta = import ./meta.nix lib // {
    description = "Ducks Under Central Command: the desktop app";
    mainProgram = "ducc-desktop";
  };
}
