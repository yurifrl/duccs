//! Links that ask for a window of their own: `target="_blank"` and `window.open`. The page is a
//! plain web page served by the core, so the shell answers for it; left unanswered, every webview
//! Tauri runs on drops the request in silence.

use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{Runtime, Url};

/// Sends the address to the person's default browser and never makes a second window here: the one
/// window stays on the core. Refusing the request leaves that window where it is.
pub fn new_window<R: Runtime>(url: Url, _: NewWindowFeatures) -> NewWindowResponse<R> {
    if for_browser(&url) {
        if let Err(error) = open::that_detached(url.as_str()) {
            eprintln!("ducc: the browser could not be opened: {error}");
        }
    }
    NewWindowResponse::Deny
}

/// Only web addresses are handed to the system. Any other scheme would let a link in a duck's
/// answer start whatever program claims it.
fn for_browser(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn browser(address: &str) -> bool {
        for_browser(&Url::parse(address).expect("an address"))
    }

    #[test]
    fn web_addresses_go_to_the_browser() {
        assert!(browser("https://github.com/yurifrl/duccs/issues/new?title=a%20b"));
        assert!(browser("HTTP://127.0.0.1:51234/page"));
    }

    #[test]
    fn every_other_scheme_is_refused() {
        for address in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "mailto:someone@example.com",
            "ssh://host",
            "about:blank",
        ] {
            assert!(!browser(address), "{address}");
        }
    }
}
