{
  description = "ducc development environment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      devShells = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
          tauriLibraries = with pkgs; [
            gtk3
            webkitgtk_4_1
            libsoup_3
            glib
            glib-networking
            cairo
            gdk-pixbuf
            pango
            librsvg
            dbus
            openssl
            xz
            libxkbcommon
            libayatana-appindicator
            gst_all_1.gstreamer
            gst_all_1.gst-plugins-base
            gst_all_1.gst-plugins-good
          ];
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              bun
              cargo
              rustc
              pkg-config
            ] ++ tauriLibraries;

            LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath tauriLibraries;
            GIO_EXTRA_MODULES = "${pkgs.glib-networking}/lib/gio/modules";

            # On Wayland, GTK reads the screen DPI from these settings schemas.
            # Without them it reports -1, and WebKit lays the page out at a
            # negative scale: a blank window.
            shellHook = ''
              export XDG_DATA_DIRS="${pkgs.lib.concatMapStringsSep ":" pkgs.glib.getSchemaDataDirPath [ pkgs.gsettings-desktop-schemas pkgs.gtk3 ]}''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
            '';
          };
        });
    };
}
