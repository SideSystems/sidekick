//! A picture of what the page shows, taken by WebView2 itself (`CapturePreview`): exact to the pixel, fonts and pictures
//! from other sites included, which drawing the page again in JavaScript cannot promise. SideKick Wrapped saves its slides
//! with it; the page cuts out the part it wants.

use crate::error::{AppError, AppResult};

/// The whole visible page of the calling window as PNG bytes.
#[tauri::command]
pub async fn capture_page(webview: tauri::Webview) -> AppResult<tauri::ipc::Response> {
    let bytes = capture(&webview).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(windows)]
async fn capture(webview: &tauri::Webview) -> AppResult<Vec<u8>> {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::System::Com::{IStream, STATFLAG_NONAME, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    let failed = |what: &str| AppError::InvalidResponse { message: format!("page capture: {what}") };
    let (done, result) = tokio::sync::oneshot::channel::<Result<Vec<u8>, String>>();
    webview
        .with_webview(move |platform| {
            // Runs on the window's thread, where WebView2 must be called.
            let started = (|| -> windows::core::Result<()> {
                unsafe {
                    let core = platform.controller().CoreWebView2()?;
                    let stream: IStream = SHCreateMemStream(None).ok_or_else(windows::core::Error::from_thread)?;
                    let target = stream.clone();
                    let handler = CapturePreviewCompletedHandler::create(Box::new(move |outcome| {
                        let read = (|| -> windows::core::Result<Vec<u8>> {
                            outcome?;
                            let mut stat = Default::default();
                            target.Stat(&mut stat, STATFLAG_NONAME)?;
                            target.Seek(0, STREAM_SEEK_SET, None)?;
                            let mut bytes = vec![0u8; stat.cbSize as usize];
                            let mut got = 0u32;
                            target.Read(bytes.as_mut_ptr().cast(), bytes.len() as u32, Some(&mut got)).ok()?;
                            bytes.truncate(got as usize);
                            Ok(bytes)
                        })();
                        let _ = done.send(read.map_err(|e| e.message()));
                        Ok(())
                    }));
                    core.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)
                }
            })();
            if let Err(error) = started {
                log::warn!("page capture: could not start: {}", error.message());
            }
        })
        .map_err(|_| failed("no webview"))?;
    let bytes = tokio::time::timeout(std::time::Duration::from_secs(10), result)
        .await
        .map_err(|_| failed("timed out"))?
        .map_err(|_| failed("not started"))?
        .map_err(|message| failed(&message))?;
    if bytes.is_empty() {
        return Err(failed("empty picture"));
    }
    Ok(bytes)
}

#[cfg(not(windows))]
async fn capture(_webview: &tauri::Webview) -> AppResult<Vec<u8>> {
    Err(AppError::invalid_request("page capture is only available on Windows"))
}
