# What the desktop shell needs from the system it runs on. The development shell builds
# against it and the package runs in it, so it is written once, here.
{ lib
, gtk3
, webkitgtk_4_1
, libsoup_3
, glib
, glib-networking
, cairo
, gdk-pixbuf
, pango
, librsvg
, dbus
, openssl
, xz
, libxkbcommon
, libayatana-appindicator
, gst_all_1
, gsettings-desktop-schemas
}:
{
  libraries = [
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

  # On Wayland, GTK reads the screen DPI from the settings schemas. Without them it
  # reports -1, and WebKit lays the page out at a negative scale: a blank window.
  environment = ''
    export GIO_EXTRA_MODULES="${glib-networking}/lib/gio/modules"
    export XDG_DATA_DIRS="${lib.concatMapStringsSep ":" glib.getSchemaDataDirPath [ gsettings-desktop-schemas gtk3 ]}''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
  '';
}
