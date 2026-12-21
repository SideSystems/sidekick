//! The title and icon of any web page a chat link points to, for the link chip. Unlike
//! `link_preview` (a few fixed sites) the address here comes from a chatter, so
//! it is treated as hostile: https on the default port only, no address
//! literals, every address the host resolves to must be public (the request is
//! then pinned to it), redirects are followed by hand with the same checks, and
//! only the start of an HTML page (and one small icon file) is read.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::LazyLock;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use regex::Regex;
use serde::Serialize;
use reqwest::header::{CONTENT_TYPE, LOCATION};
use tokio::sync::Semaphore;
use url::{Host, Url};

use crate::error::{AppError, AppResult};
use crate::kick::USER_AGENT;
use crate::link_preview::{clean, decode_entities, meta_content};

const TIMEOUT: Duration = Duration::from_secs(6);
const MAX_REDIRECTS: usize = 3;
const MAX_PAGE_BYTES: usize = 256 * 1024;
const MAX_ICON_BYTES: usize = 64 * 1024;
/// Icons tried per page: the ones it names, then /favicon.ico.
const MAX_ICON_TRIES: usize = 3;

/// A busy chat posts many links at once; only a few are fetched at a time.
static LIMIT: Semaphore = Semaphore::const_new(4);

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_multicast()
        || ip.is_documentation()
        || a == 0
        || (a == 100 && (64..128).contains(&b)) // carrier-grade NAT
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (b == 18 || b == 19)) // benchmarking
        || a >= 240)
}

/// An address on the public internet: not this machine, the local network, or anything reserved.
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public_v4(v4);
            }
            let s = v6.segments();
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00 // unique local
                || (s[0] & 0xffc0) == 0xfe80 // link local
                || (s[0] == 0x64 && s[1] == 0xff9b) // NAT64 (embeds a v4 address)
                || (s[0] == 0x2001 && (s[1] == 0 || s[1] == 0xdb8)) // Teredo, documentation
                || s[0] == 0x2002) // 6to4
        }
    }
}

/// The host name of a link that may be fetched: https, the default port, no credentials, a real domain name.
fn fetchable_host(url: &Url) -> Option<String> {
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    match url.host()? {
        Host::Domain(domain) if domain.contains('.') && !domain.ends_with(".local") && !domain.ends_with(".internal") => Some(domain.to_string()),
        _ => None,
    }
}

/// The page's title: its `<title>`, else its `og:title`.
fn title_of(html: &str) -> Option<String> {
    static TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").expect("valid regex"));
    TITLE
        .captures(html)
        .and_then(|c| clean(&decode_entities(&c[1])))
        .or_else(|| meta_content(html, "og:title"))
}

/// One request to a checked host, pinned to the address that was checked. Returns the response, or `None` when the host is not allowed.
async fn get_checked(url: &Url, accept: &str) -> AppResult<Option<reqwest::Response>> {
    let Some(host) = fetchable_host(url) else { return Ok(None) };
    let Ok(addrs) = tokio::net::lookup_host((host.as_str(), 443)).await else { return Ok(None) };
    let addrs: Vec<SocketAddr> = addrs.collect();
    if addrs.is_empty() || !addrs.iter().all(|a| is_public(a.ip())) {
        return Ok(None);
    }
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(TIMEOUT)
        .resolve(&host, addrs[0])
        .build()?;
    Ok(Some(client.get(url.as_str()).header("Accept", accept).send().await?))
}

struct Fetched {
    url: Url,
    content_type: String,
    body: Vec<u8>,
}

enum Read {
    /// An HTML page, up to the end of its head.
    HtmlHead,
    /// A whole file, refused when it is larger than this.
    Whole(usize),
}

/// GET with the checks above, following redirects by hand. `None` when anything is not allowed or not what was asked for.
async fn fetch(start: Url, accept: &str, read: Read) -> AppResult<Option<Fetched>> {
    let mut url = start;
    for _ in 0..=MAX_REDIRECTS {
        let Some(mut response) = get_checked(&url, accept).await? else { return Ok(None) };
        if response.status().is_redirection() {
            let Some(next) = response.headers().get(LOCATION).and_then(|v| v.to_str().ok()).and_then(|l| url.join(l).ok()) else {
                return Ok(None);
            };
            url = next;
            continue;
        }
        if !response.status().is_success() {
            return Ok(None);
        }
        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|t| t.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
            .unwrap_or_default();
        let mut body: Vec<u8> = Vec::new();
        match read {
            Read::HtmlHead => {
                if content_type != "text/html" && content_type != "application/xhtml+xml" {
                    return Ok(None);
                }
                // The title is near the top: stop at the end of the head, or after a few hundred KB.
                // Scan only the newly appended bytes (plus a 7-byte overlap for split tags) instead of re-scanning the entire buffer.
                while let Some(chunk) = response.chunk().await? {
                    let scan_from = body.len().saturating_sub(7);
                    body.extend_from_slice(&chunk);
                    let window = String::from_utf8_lossy(&body[scan_from..]).to_ascii_lowercase();
                    if body.len() >= MAX_PAGE_BYTES || window.contains("</head>") || window.contains("<body") {
                        break;
                    }
                }
            }
            Read::Whole(max) => {
                while let Some(chunk) = response.chunk().await? {
                    body.extend_from_slice(&chunk);
                    if body.len() > max {
                        return Ok(None);
                    }
                }
            }
        }
        return Ok(Some(Fetched { url, content_type, body }));
    }
    Ok(None)
}

/// Where a page says its icon is, best first (`<link rel="icon">`, then an apple-touch-icon), then the default /favicon.ico.
fn icon_candidates(html: &str, base: &Url) -> Vec<Url> {
    static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<link\s[^>]*>").expect("valid regex"));
    static REL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)\brel\s*=\s*(?:"([^"]*)"|'([^']*)')"#).expect("valid regex"));
    static HREF: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')"#).expect("valid regex"));
    let value = |re: &Regex, tag: &str| re.captures(tag).and_then(|c| c.get(1).or_else(|| c.get(2))).map(|m| decode_entities(m.as_str()));

    let mut found: Vec<(u8, Url)> = Vec::new();
    for tag in LINK.find_iter(html) {
        let (Some(rel), Some(href)) = (value(&REL, tag.as_str()), value(&HREF, tag.as_str())) else { continue };
        let rel = rel.to_ascii_lowercase();
        let rank = match rel.split_whitespace().collect::<Vec<_>>().as_slice() {
            ["icon"] | ["shortcut", "icon"] => 0,
            ["apple-touch-icon"] | ["apple-touch-icon-precomposed"] => 1,
            _ => continue,
        };
        if let Ok(url) = base.join(href.trim()) {
            found.push((rank, url));
        }
    }
    found.sort_by_key(|(rank, _)| *rank);
    let mut urls: Vec<Url> = found.into_iter().map(|(_, url)| url).collect();
    if let Ok(default) = base.join("/favicon.ico") {
        urls.push(default);
    }
    let mut seen: Vec<Url> = Vec::new();
    urls.retain(|u| {
        let new = !seen.contains(u);
        seen.push(u.clone());
        new
    });
    urls.truncate(MAX_ICON_TRIES);
    urls
}

/// The icon as a data URL, so the page never has to load it itself (the CSP allows data images, and the checks above stay in force).
async fn fetch_icon(candidates: Vec<Url>) -> Option<String> {
    for url in candidates {
        let Ok(Some(file)) = fetch(url, "image/*", Read::Whole(MAX_ICON_BYTES)).await else { continue };
        let content_type = match file.content_type.as_str() {
            "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/svg+xml" | "image/x-icon" | "image/vnd.microsoft.icon" => file.content_type.as_str(),
            // Many servers send .ico files as plain binary.
            "application/octet-stream" | "" if file.url.path().ends_with(".ico") => "image/x-icon",
            _ => continue,
        };
        if file.body.is_empty() {
            continue;
        }
        return Some(format!("data:{content_type};base64,{}", STANDARD.encode(&file.body)));
    }
    None
}

/// What a link's page calls itself, and its icon.
#[derive(Debug, PartialEq, Serialize)]
pub struct PageInfo {
    pub title: Option<String>,
    /// A data URL.
    pub icon: Option<String>,
}

/// The title and icon of the page a link points to, or `None` when it has neither or may not be fetched.
#[tauri::command]
pub async fn page_info(link: String) -> AppResult<Option<PageInfo>> {
    let url = Url::parse(&link).map_err(|_| AppError::invalid_request("not a link"))?;
    if fetchable_host(&url).is_none() {
        return Ok(None);
    }
    let _permit = LIMIT.acquire().await.map_err(|_| AppError::invalid_request("shutting down"))?;
    let Some(page) = fetch(url, "text/html,application/xhtml+xml", Read::HtmlHead).await? else { return Ok(None) };
    let html = String::from_utf8_lossy(&page.body);
    let title = title_of(&html);
    let icon = fetch_icon(icon_candidates(&html, &page.url)).await;
    Ok((title.is_some() || icon.is_some()).then_some(PageInfo { title, icon }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host(link: &str) -> Option<String> {
        fetchable_host(&Url::parse(link).unwrap())
    }

    #[test]
    fn fetches_only_plain_https_domains() {
        assert_eq!(host("https://rivercat.online/minecraft").as_deref(), Some("rivercat.online"));
        assert_eq!(host("http://rivercat.online/"), None);
        assert_eq!(host("https://rivercat.online:8443/"), None);
        assert_eq!(host("https://user:pw@rivercat.online/"), None);
        assert_eq!(host("https://127.0.0.1/"), None);
        assert_eq!(host("https://[::1]/"), None);
        assert_eq!(host("https://localhost/"), None);
        assert_eq!(host("https://printer.local/"), None);
        // 127.0.0.1 written as one number: the URL parser turns it into an address.
        assert_eq!(host("https://2130706433/"), None);
    }

    #[test]
    fn tells_public_addresses_from_the_rest() {
        let public = |ip: &str| is_public(ip.parse().unwrap());
        assert!(public("93.184.216.34"));
        assert!(public("2606:2800:220:1:248:1893:25c8:1946"));
        for private in ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255"] {
            assert!(!public(private), "{private}");
        }
        for private in ["::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "ff02::1"] {
            assert!(!public(private), "{private}");
        }
    }

    #[test]
    fn finds_the_icon_best_first() {
        let html = r#"<head><link rel="apple-touch-icon" href="/apple.png"><link rel="mask-icon" href="/mask.svg"><link href="/static/fav.png?v=2" rel="icon" type="image/png"></head>"#;
        let base = Url::parse("https://rivercat.online/minecraft").unwrap();
        let urls: Vec<String> = icon_candidates(html, &base).iter().map(Url::to_string).collect();
        assert_eq!(urls, ["https://rivercat.online/static/fav.png?v=2", "https://rivercat.online/apple.png", "https://rivercat.online/favicon.ico"]);
    }

    #[test]
    fn reads_the_title() {
        assert_eq!(title_of("<html><head><title>  RiverCat\n &amp; Friends &#39;24 </title></head>").as_deref(), Some("RiverCat & Friends '24"));
        assert_eq!(title_of(r#"<head><meta property="og:title" content="Only OG"></head>"#).as_deref(), Some("Only OG"));
        assert_eq!(title_of("<head></head>"), None);
    }
}
