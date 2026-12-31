# The command line, from the archive a release publishes. `src` is that archive.
{ lib, stdenvNoCC, buildFHSEnv, version, src }:
let
  # The archive holds one folder, named by the generation in it. It is not laid out as
  # `releases/<id>` with a `current` link, which is how DUCCS knows this copy is not its
  # own to update.
  files = stdenvNoCC.mkDerivation {
    pname = "ducc-files";
    inherit version src;
    installPhase = ''
      runHook preInstall
      mkdir -p "$out/lib"
      cp -a . "$out/lib/ducc"
      runHook postInstall
    '';
    # No fixup at all: stripping or patchelf corrupts a program Bun compiled (it
    # segfaults on arm64), and the release is checked against the hashes of its files.
    dontFixup = true;
  };
in
buildFHSEnv {
  pname = "ducc";
  inherit version;

  # Unpatched programs look for their loader in the usual place.
  runScript = "${files}/lib/ducc/ducc";

  # A command starts the shared core in the background, which outlives it.
  dieWithParent = false;

  meta = import ./meta.nix lib // {
    description = "Ducks Under Central Command: the command line";
    mainProgram = "ducc";
  };
}
