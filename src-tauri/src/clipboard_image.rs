//! The picture in the clipboard, for pasting into the chat on Linux. WebKitGTK before 2.54 (the AppImage carries one) gives the
//! page a paste event with nothing in it when the clipboard holds a picture, and the page's own `navigator.clipboard.read()`
//! depends on a permission. GTK reads the same clipboard without either.

use crate::error::AppResult;

/// What the page can upload, best first: a GIF would lose its animation as a PNG, and apps offer the others converted from their PNG.
#[cfg(any(target_os = "linux", test))]
const TYPES: [&str; 4] = ["image/gif", "image/png", "image/jpeg", "image/webp"];

#[cfg(any(target_os = "linux", test))]
fn best_type(offered: &[String]) -> Option<&'static str> {
    TYPES.into_iter().find(|wanted| offered.iter().any(|o| o == wanted))
}

/// The bytes of the picture in the clipboard; empty when it holds none.
#[tauri::command]
pub async fn clipboard_image(app: tauri::AppHandle) -> AppResult<tauri::ipc::Response> {
    #[cfg(target_os = "linux")]
    let bytes = read(&app).await?;
    #[cfg(not(target_os = "linux"))]
    let bytes = {
        let _ = app;
        Vec::new()
    };
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(target_os = "linux")]
async fn read(app: &tauri::AppHandle) -> AppResult<Vec<u8>> {
    use crate::error::AppError;
    use gtk::gdk;

    /// The app that owns the clipboard may convert a large picture first, or never answer.
    const TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

    let failed = |why: String| AppError::InvalidResponse { message: format!("could not read the clipboard: {why}") };
    let (tx, rx) = tokio::sync::oneshot::channel::<Vec<u8>>();
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
        // Callbacks, not `wait_for_…`: those run a nested main loop.
        clipboard.request_contents(&gdk::Atom::intern("TARGETS"), move |clipboard, targets| {
            let offered: Vec<String> = targets.targets().unwrap_or_default().into_iter().map(|t| t.name().to_string()).collect();
            let Some(wanted) = best_type(&offered) else {
                let _ = tx.send(Vec::new());
                return;
            };
            clipboard.request_contents(&gdk::Atom::intern(wanted), move |_, picture| {
                // The length is -1 when the other app did not hand it over.
                let _ = tx.send(if picture.length() > 0 { picture.data() } else { Vec::new() });
            });
        });
    })
    .map_err(|e| failed(e.to_string()))?;
    match tokio::time::timeout(TIMEOUT, rx).await {
        Ok(Ok(bytes)) => Ok(bytes),
        Ok(Err(_)) => Err(failed("the request was dropped".into())),
        Err(_) => Err(failed("no answer in time".into())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offered(list: &[&str]) -> Vec<String> {
        list.iter().map(|t| t.to_string()).collect()
    }

    #[test]
    fn picks_a_type_the_page_can_upload() {
        assert_eq!(best_type(&offered(&["application/x-qt-image", "image/avif", "image/jpeg", "image/png"])), Some("image/png"));
        assert_eq!(best_type(&offered(&["image/png", "image/gif"])), Some("image/gif"));
    }

    #[test]
    fn text_is_no_picture() {
        assert_eq!(best_type(&offered(&["UTF8_STRING", "text/plain", "image/x-unknown"])), None);
        assert_eq!(best_type(&[]), None);
    }
}
