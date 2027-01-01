// What the release workflows need configured on a repository, and how to get each value.
// Text may use `code` and **bold**; nothing else is interpreted.
window.DATA = window.DATA || {}
window.DATA.releaseSecrets = {
  intro:
    "The nightly and release workflows sign and notarize the macOS app, sign every update, and write the Homebrew casks. " +
    "They read seven secrets and one variable from the repository's settings. " +
    "This page creates each of them. In every command, replace OWNER/REPO with the repository that runs the workflows.",
  sections: [
    {
      id: "p12",
      title: "The Developer ID certificate",
      names: ["DEVELOPER_ID_APPLICATION", "MACOS_SIGNING_P12_BASE64", "MACOS_SIGNING_P12_PASSWORD"],
      time: "10 minutes",
      why: "Signs the macOS app and its disk image. It needs a paid Apple Developer membership, and only the team's Account Holder can create this kind of certificate. If you already have one with its private key, start at step 3.",
      blocks: [
        { steps: [
          "In Keychain Access, open **Certificate Assistant**, choose **Request a Certificate From a Certificate Authority**, and save the request to disk.",
          "On Apple's certificates page (link below), add a **Developer ID Application** certificate from that request. When Apple asks which intermediary, choose **G2 Sub-CA**: a certificate from the previous one ends on 1 February 2027, whenever it was made. Download it and open it.",
          "In Keychain Access, pick the **login** keychain and the **My Certificates** tab, and check that a private key sits under the certificate.",
          "Right-click the certificate, choose **Export**, keep the format **Personal Information Exchange (.p12)** and save it as `developer-id.p12`.",
          "Give the file a password when asked. It cannot be empty: the workflow refuses an empty value.",
        ] },
        { p: "List the signing identities to get the certificate's full name:" },
        { cmd: "security find-identity -v -p codesigning" },
        { p: "Store that name. It is not a secret, so it is a variable:" },
        { cmd: "gh variable set DEVELOPER_ID_APPLICATION -R OWNER/REPO --body 'Developer ID Application: NAME (TEAM_ID)'" },
        { p: "Store the file, encoded:" },
        { cmd: "base64 -i developer-id.p12 | gh secret set MACOS_SIGNING_P12_BASE64 -R OWNER/REPO" },
        { p: "Store its password (paste it at the prompt):" },
        { cmd: "gh secret set MACOS_SIGNING_P12_PASSWORD -R OWNER/REPO" },
        { note: "Keep the file and its password in a password manager, then delete the exported copy. GitHub never shows a stored secret again." },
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
      time: "3 minutes",
      why: "Lets the workflow send the app and the disk image to Apple's notary service.",
      blocks: [
        { steps: [
          "Open the API keys page (link below): **Users and Access**, **Integrations**, **App Store Connect API**, **Team Keys**.",
          "Copy the **Issuer ID** shown above the list. It is the same for every key of the team.",
          "Click **+**, name the key, choose the access **Developer** (enough to notarize) and generate it.",
          "Click **Download** on the new row. The file is named `AuthKey_<KEY ID>.p8`, and the row shows the same **Key ID**.",
        ] },
        { p: "Store the key file, encoded (put the real file name):" },
        { cmd: "base64 -i AuthKey_XXXXXXXXXX.p8 | gh secret set ASC_API_KEY_P8_BASE64 -R OWNER/REPO" },
        { p: "Store the Key ID (paste it at the prompt):" },
        { cmd: "gh secret set ASC_KEY_ID -R OWNER/REPO" },
        { p: "Store the Issuer ID (paste it at the prompt):" },
        { cmd: "gh secret set ASC_ISSUER_ID -R OWNER/REPO" },
        { note: "Keep the `.p8` file in a password manager. Apple lets you download it once." },
      ],
      links: [
        { label: "App Store Connect: API keys", href: "https://appstoreconnect.apple.com/access/integrations/api" },
        { label: "Apple: creating API keys", href: "https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api" },
      ],
    },
    {
      id: "updater",
      title: "The update signing key",
      names: ["TAURI_SIGNING_PRIVATE_KEY"],
      time: "2 minutes",
      why: "Signs every update, so an installed copy accepts only builds made by the holder of this key. A fork needs its own.",
      blocks: [
        { p: "From `apps/desktop`, generate a key pair outside the checkout. `--ci` leaves out the password, which the workflow expects to be empty:" },
        { cmd: "bunx tauri signer generate --ci -w ~/ducc-updater.key" },
        { p: "Store the private half:" },
        { cmd: "gh secret set TAURI_SIGNING_PRIVATE_KEY -R OWNER/REPO < ~/ducc-updater.key" },
        { p: "Put the contents of `ducc-updater.key.pub` in `UPDATE_PUBLIC_KEY` and the fork's own releases address in `RELEASES`, both in `packages/contracts/src/distribution.ts`. `install.sh` holds that address too: change it there. Commit them." },
        { note: "Back up the private half outside GitHub before the first release. Every installed copy trusts this one key, so if it is lost, no copy can be updated again without being reinstalled by hand." },
      ],
      links: [
        { label: "Tauri: signing updates", href: "https://v2.tauri.app/plugin/updater/#signing-updates" },
      ],
    },
    {
      id: "tap",
      title: "The Homebrew tap token",
      names: ["HOMEBREW_TAP_TOKEN"],
      time: "2 minutes",
      why: "A release and a nightly each commit their cask to the tap, which is another repository. The workflow's own token reaches only the repository it runs in. A nightly without this one still publishes, and only leaves its cask unwritten.",
      blocks: [
        { p: "A fork needs its own tap: a public repository with a `Casks` folder. Name it in `.github/workflows/release.yml` and `.github/workflows/nightly.yml`, and point the casks in `packaging/homebrew` at the fork's releases." },
        { steps: [
          "Open the new fine-grained token page (link below).",
          "Name the token and pick an expiration. After it expires, a release fails, and so does a nightly once it has published, until the token is replaced.",
          "Under **Repository access** choose **Only select repositories** and pick the tap.",
          "Under **Permissions**, **Repository permissions**, set **Contents** to **Read and write**. Leave everything else as it is.",
          "Generate the token and copy it.",
        ] },
        { p: "Store it (paste it at the prompt):" },
        { cmd: "gh secret set HOMEBREW_TAP_TOKEN -R OWNER/REPO" },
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
      time: "10 seconds",
      why: "GitHub lists the names and never the values. The variable should be there, and these seven secrets.",
      blocks: [
        { cmd: "gh variable list -R OWNER/REPO" },
        { cmd: "gh secret list -R OWNER/REPO" },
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
}
