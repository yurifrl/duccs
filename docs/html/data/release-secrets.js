// What the release workflows need configured on the repository, and how to get each value.
// Text may use `code` and **bold**; nothing else is interpreted.
window.DATA = window.DATA || {}
window.DATA.releaseSecrets = {
  repo: "yurifrl/duccs",
  checked: "2026-12-31",
  intro:
    "The nightly and release workflows sign and notarize the macOS app, sign every update, and bump the Homebrew cask. " +
    "They read seven secrets and one variable from the repository settings. Two are already there. " +
    "This page walks through the other six, in the order that takes the least time.",
  found: [
    { where: "yurifrl/duccs", what: "Variable `DEVELOPER_ID_APPLICATION` and secret `TAURI_SIGNING_PRIVATE_KEY` are set. Nothing else is." },
    { where: "alt-tab, MicSync, toggleMute", what: "All three hold the same Apple secrets, but GitHub never shows a stored secret again, so they cannot be copied out of those repositories." },
    { where: "This Mac's keychain", what: "The identity **Developer ID Application: Yuri Freire Lima (U9WN2GW95A)** is in the login keychain with its private key, so the certificate file can be exported here." },
    { where: "Key files on disk", what: "No `AuthKey_*.p8` in `~/.appstoreconnect/private_keys`, `~/private_keys`, `~/.private_keys` or `~/Downloads`. The App Store Connect key is in 1Password or needs a new one." },
    { where: "1Password", what: "Not checked: the permission check stopped the listing. Step 2 is the one command that looks." },
    { where: "Notes in other repos", what: "Only alt-tab's Sparkle plan says how a value was made (the tap token). Nothing records how the certificate file or the App Store Connect key were produced." },
  ],
  sections: [
    {
      id: "public",
      title: "Make the repository public",
      names: [],
      state: "todo",
      time: "10 seconds",
      why: "Homebrew and the updater download from GitHub Releases without signing in. You chose Public in the Inbox; the permission check would not let an agent flip it.",
      blocks: [
        { cmd: "gh repo edit yurifrl/duccs --visibility public --accept-visibility-change-consequences" },
        { check: "gh repo view yurifrl/duccs --json visibility -q .visibility", expect: "PUBLIC" },
      ],
    },
    {
      id: "onepassword",
      title: "Look in 1Password first",
      names: [],
      state: "todo",
      time: "1 minute",
      why: "Any value you saved when you set up alt-tab can be piped straight into the secret without appearing on screen, which skips the matching step below.",
      blocks: [
        { p: "List the items whose titles look related:" },
        { cmd: "op item list --account=my.1password.com --format=json | jq -r '.[] | \"\\(.title)  [\\(.vault.name)]\"' | grep -iE 'apple|developer id|p12|notar|app store connect|authkey|asc|homebrew|tap|alt-tab|micsync|togglemute'" },
        { p: "For a text field (a password, a key ID, a token), replace the three placeholders:" },
        { cmd: "op read --account=my.1password.com 'op://Private/ITEM/FIELD' | gh secret set SECRET_NAME -R yurifrl/duccs" },
        { p: "For an attached file (`.p12` or `.p8`), encode it on the way:" },
        { cmd: "op read --account=my.1password.com 'op://Private/ITEM/FILE_NAME' | base64 | gh secret set SECRET_NAME -R yurifrl/duccs" },
      ],
    },
    {
      id: "p12",
      title: "The Developer ID certificate",
      names: ["MACOS_SIGNING_P12_BASE64", "MACOS_SIGNING_P12_PASSWORD"],
      state: "todo",
      time: "3 minutes",
      why: "Signs the app and the DMG. The certificate and its private key are already in this Mac's login keychain; the workflow needs them as one password-protected file.",
      blocks: [
        { steps: [
          "Open Keychain Access (command below), pick the **login** keychain and the **My Certificates** tab.",
          "Find **Developer ID Application: Yuri Freire Lima (U9WN2GW95A)**. Open its arrow and check a private key sits under it.",
          "Right-click the certificate, choose **Export**, keep the format **Personal Information Exchange (.p12)** and save it as `developer-id.p12` in Downloads.",
          "Type a new password for the file. This password is `MACOS_SIGNING_P12_PASSWORD`. Then enter your Mac login password to allow the export.",
        ] },
        { cmd: "open -a 'Keychain Access'" },
        { p: "Store the file, encoded:" },
        { cmd: "base64 -i ~/Downloads/developer-id.p12 | gh secret set MACOS_SIGNING_P12_BASE64 -R yurifrl/duccs" },
        { p: "Store its password (paste it at the prompt):" },
        { cmd: "gh secret set MACOS_SIGNING_P12_PASSWORD -R yurifrl/duccs" },
        { note: "Save the file and its password in 1Password, then delete the copy in Downloads. With both saved, the next repository takes one piped command instead of an export." },
      ],
      links: [
        { label: "Apple: Developer ID certificates", href: "https://developer.apple.com/help/account/certificates/create-developer-id-certificates/" },
        { label: "Your certificates", href: "https://developer.apple.com/account/resources/certificates/list" },
      ],
    },
    {
      id: "asc",
      title: "The App Store Connect API key",
      names: ["ASC_API_KEY_P8_BASE64", "ASC_KEY_ID", "ASC_ISSUER_ID"],
      state: "todo",
      time: "3 minutes",
      why: "Lets the workflow send the app to Apple's notary service. Apple lets you download a key's `.p8` file once, so unless you kept alt-tab's file, make a new key. A new key does not affect alt-tab.",
      blocks: [
        { steps: [
          "Open the API keys page (link below): **Users and Access**, **Integrations**, **App Store Connect API**, **Team Keys**.",
          "Copy the **Issuer ID** shown above the list. It is the same for every key of the team.",
          "Click **+**, name the key `duccs notarization`, choose the access **Developer** (enough to notarize) and generate it.",
          "Click **Download** on the new row. The file is named `AuthKey_<KEY ID>.p8`, and the row shows the same **Key ID**.",
        ] },
        { p: "Store the key file, encoded (put the real file name):" },
        { cmd: "base64 -i ~/Downloads/AuthKey_XXXXXXXXXX.p8 | gh secret set ASC_API_KEY_P8_BASE64 -R yurifrl/duccs" },
        { p: "Store the Key ID (the ten characters from the file name):" },
        { cmd: "gh secret set ASC_KEY_ID -R yurifrl/duccs --body XXXXXXXXXX" },
        { p: "Store the Issuer ID:" },
        { cmd: "gh secret set ASC_ISSUER_ID -R yurifrl/duccs --body 00000000-0000-0000-0000-000000000000" },
        { note: "Save the `.p8`, the Key ID and the Issuer ID in 1Password. Apple will not give you the file again." },
      ],
      links: [
        { label: "App Store Connect: API keys", href: "https://appstoreconnect.apple.com/access/integrations/api" },
        { label: "Apple: creating API keys", href: "https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api" },
      ],
    },
    {
      id: "tap",
      title: "The Homebrew tap token",
      names: ["HOMEBREW_TAP_TOKEN"],
      state: "todo",
      time: "2 minutes",
      why: "A release commits the new version and checksum to `yurifrl/homebrew-casks`. The workflow's own token only reaches this repository, so it needs one that can write to the tap.",
      blocks: [
        { steps: [
          "Open the new fine-grained token page (link below).",
          "Name it `duccs release`. Pick an expiration; a release stops with a clear message once it runs out.",
          "Under **Repository access** choose **Only select repositories** and pick `yurifrl/homebrew-casks`.",
          "Under **Permissions**, **Repository permissions**, set **Contents** to **Read and write**. Leave everything else as it is.",
          "Generate the token and copy it.",
        ] },
        { p: "Store it (paste it at the prompt):" },
        { cmd: "gh secret set HOMEBREW_TAP_TOKEN -R yurifrl/duccs" },
        { note: "The token alt-tab uses also works if you saved it and it has not expired. The token list shows each one's expiry." },
      ],
      links: [
        { label: "GitHub: new fine-grained token", href: "https://github.com/settings/personal-access-tokens/new" },
        { label: "Your tokens", href: "https://github.com/settings/personal-access-tokens" },
      ],
    },
    {
      id: "verify",
      title: "Check the list",
      names: [],
      state: "todo",
      time: "10 seconds",
      why: "Seven names should come back. Then answer in the Inbox thread and the next nightly signs and notarizes the Mac build.",
      blocks: [
        { cmd: "gh secret list -R yurifrl/duccs" },
        { list: [
          "ASC_API_KEY_P8_BASE64",
          "ASC_ISSUER_ID",
          "ASC_KEY_ID",
          "HOMEBREW_TAP_TOKEN",
          "MACOS_SIGNING_P12_BASE64",
          "MACOS_SIGNING_P12_PASSWORD",
          "TAURI_SIGNING_PRIVATE_KEY",
        ] },
      ],
    },
  ],
  done: [
    {
      name: "DEVELOPER_ID_APPLICATION",
      kind: "variable",
      what: "The name of the signing identity, the same value alt-tab uses. It is not a secret.",
    },
    {
      name: "TAURI_SIGNING_PRIVATE_KEY",
      kind: "secret",
      what:
        "Signs every update so an installed copy accepts only builds from this repository. Generated on this Mac on 2026-12-31; the private half is in `~/.tauri/ducc-updater.key` and nowhere else but the GitHub secret.",
      warn:
        "Back it up. Every installed copy trusts this one key, so if it is lost no copy can ever be updated again without a manual reinstall.",
      cmd: "op document create ~/.tauri/ducc-updater.key --title 'DUCC updater signing key' --vault Private --account=my.1password.com",
    },
  ],
}
