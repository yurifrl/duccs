# The cask of the newest release. The Release workflow writes this file to
# yurifrl/homebrew-casks with the three @...@ values filled in; edit it here.
cask "yurifrl-duccs" do
  arch arm: "arm64", intel: "x64"

  version "@VERSION@"
  sha256 arm:   "@SHA256_ARM64@",
         intel: "@SHA256_X64@"

  url "https://github.com/yurifrl/duccs/releases/download/v#{version}/DUCCS-macos-#{arch}.dmg"
  name "DUCCS"
  desc "Chat where AI ducks help you understand code"
  homepage "https://github.com/yurifrl/duccs"

  # The app offers each new release itself, so `brew upgrade` leaves it alone unless asked with --greedy.
  auto_updates true
  conflicts_with cask: "yurifrl-duccs@nightly"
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
