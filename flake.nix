{
  description = "Ducks Under Central Command";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;

      # Written by scripts/nix-sources.ts when a release is published: the version and,
      # for each system, where its files are and their hashes.
      sources = ./packaging/nix/sources.json;
      released = nixpkgs.lib.importJSON sources;

      packagesFor = system:
        let
          pkgs = import nixpkgs { inherit system; };
          build = recipe: kind: pkgs.callPackage recipe {
            inherit (released) version;
            src = pkgs.fetchurl released.systems.${system}.${kind};
          };
          ducc-desktop = build ./packaging/nix/desktop.nix "desktop";
        in
        {
          inherit ducc-desktop;
          ducc = build ./packaging/nix/cli.nix "cli";
          default = ducc-desktop;
        };
    in
    {
      # Until the first release there is nothing to package and no hash to give. Without
      # this condition `nix flake show` would fail on the missing file.
      packages = nixpkgs.lib.optionalAttrs (builtins.pathExists sources) (forAllSystems packagesFor);

      devShells = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
          runtime = pkgs.callPackage ./packaging/nix/desktop-runtime.nix { };
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              bun
              cargo
              rustc
              pkg-config
            ] ++ runtime.libraries;

            LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath runtime.libraries;
            shellHook = runtime.environment;
          };
        });
    };
}
