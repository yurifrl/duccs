# The cask of the newest build of main. The Release workflow copies this file to
# yurifrl/homebrew-casks as it is; edit it here.
cask "yurifrl-duccs@nightly" do
  arch arm: "arm64", intel: "x64"

  version :latest
  sha256 :no_check

  url "https://github.com/yurifrl/duccs/releases/download/nightly/DUCCS-macos-#{arch}.dmg"
  name "DUCCS Nightly"
  desc "Chat where AI ducks help you understand code (builds of main)"
  homepage "https://github.com/yurifrl/duccs"

  # The app offers each new build of main itself.
  auto_updates true
  conflicts_with cask: "yurifrl-duccs"
  depends_on macos: ">= :ventura"

  app "DUCCS.app"

  zap trash: [
    "~/.config/ducc",
    "~/Library/Application Support/DUCC",
    "~/Library/Caches/dev.ducc.desktop",
    "~/Library/Saved Application State/dev.ducc.desktop.savedState",
    "~/Library/WebKit/dev.ducc.desktop",
  ]
end
