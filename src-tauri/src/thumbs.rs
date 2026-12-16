//! On-disk thumbnail cache for cover/icon art. Library grids showed hundreds of full-size
//! (600x900) covers at ~200px, which made WebKit decode far more pixels than it paints.
//! Thumbnails are generated lazily on one background thread; until one exists the original
//! path is returned, and `thumbs-updated` tells the UI to refresh once a batch is done.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use tauri::{AppHandle, Emitter, Manager};

pub const COVER_WIDTH: u32 = 360;
pub const ICON_WIDTH: u32 = 460;

struct Queue {
    pending: Vec<(PathBuf, u32)>,
    queued: HashSet<PathBuf>,
    worker_running: bool,
}

static QUEUE: OnceLock<Mutex<Queue>> = OnceLock::new();

fn queue() -> &'static Mutex<Queue> {
    QUEUE.get_or_init(|| {
        Mutex::new(Queue {
            pending: Vec::new(),
            queued: HashSet::new(),
            worker_running: false,
        })
    })
}

fn cache_dir(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_cache_dir().ok()?.join("thumbs");
    fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn is_remote_or_inline(s: &str) -> bool {
    s.starts_with("http://") || s.starts_with("https://") || s.starts_with("data:")
}

/// Cache file for `src` at `width`; changes when the source file does.
fn thumb_path(dir: &Path, src: &Path, width: u32) -> Option<PathBuf> {
    let meta = fs::metadata(src).ok()?;
    let mtime = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
    let mut h = DefaultHasher::new();
    src.hash(&mut h);
    (mtime, meta.len(), width).hash(&mut h);
    let ext = if src.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("png")) == Some(true) {
        "png"
    } else {
        "jpg"
    };
    Some(dir.join(format!("{:016x}.{ext}", h.finish())))
}

/// Cache file for a remote (https) image at `width`.
fn remote_thumb_path(dir: &Path, url: &str, width: u32) -> PathBuf {
    let mut h = DefaultHasher::new();
    (url, width).hash(&mut h);
    dir.join(format!("r{:016x}.jpg", h.finish()))
}

fn http() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_default()
    })
}

/// Downloads `url` once and stores it downscaled. A failed download leaves a
/// `.miss` marker so art that doesn't exist (404) isn't fetched on every scan.
fn generate_remote(url: &str, dst: &Path, width: u32) -> Result<(), String> {
    let bytes = tauri::async_runtime::block_on(async {
        let res = http().get(url).send().await.map_err(|e| e.to_string())?;
        if !res.status().is_success() {
            return Err(res.status().to_string());
        }
        res.bytes().await.map_err(|e| e.to_string())
    });
    let bytes = match bytes {
        Ok(b) => b,
        Err(e) => {
            let _ = fs::write(dst.with_extension("miss"), b"");
            return Err(e);
        }
    };
    let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;
    let thumb = if img.width() > width { img.thumbnail(width, u32::MAX) } else { img };
    let tmp = dst.with_extension("tmp");
    let mut out = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82)
        .encode_image(&thumb.to_rgb8())
        .map_err(|e| e.to_string())?;
    fs::rename(&tmp, dst).map_err(|e| e.to_string())
}

fn generate(src: &Path, dst: &Path, width: u32) -> Result<(), String> {
    // Steam's cache has PNGs named .jpg: sniff the format instead of trusting the extension.
    let reader = || -> Result<image::ImageReader<std::io::BufReader<fs::File>>, String> {
        image::ImageReader::open(src)
            .and_then(|r| r.with_guessed_format())
            .map_err(|e| e.to_string())
    };
    let r = reader()?;
    // TIFF (Cartridges covers) and GIF are re-encoded even when small: the webview may not show them.
    let web_format = matches!(r.format(), Some(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP));
    let (w, _) = r.into_dimensions().map_err(|e| e.to_string())?;
    if w <= width && web_format {
        // Already small: reuse the original by copying so the cache lookup stays uniform
        fs::copy(src, dst).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let img = reader()?.decode().map_err(|e| e.to_string())?;
    let thumb = if w > width { img.thumbnail(width, u32::MAX) } else { img };
    let tmp = dst.with_extension("tmp");
    if dst.extension().and_then(|e| e.to_str()) == Some("png") {
        thumb
            .save_with_format(&tmp, image::ImageFormat::Png)
            .map_err(|e| e.to_string())?;
    } else {
        let mut out = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82)
            .encode_image(&thumb.to_rgb8())
            .map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, dst).map_err(|e| e.to_string())
}

fn run_worker(app: AppHandle) {
    let Some(dir) = cache_dir(&app) else {
        return;
    };
    let mut made = 0usize;
    loop {
        let job = {
            let mut q = queue().lock().unwrap_or_else(|e| e.into_inner());
            match q.pending.pop() {
                Some(j) => {
                    q.queued.remove(&j.0);
                    Some(j)
                }
                None => {
                    q.worker_running = false;
                    None
                }
            }
        };
        let Some((src, width)) = job else {
            break;
        };
        let url = src.to_str().filter(|s| s.starts_with("https://"));
        let dst = match url {
            Some(url) => Some(remote_thumb_path(&dir, url, width)),
            None => thumb_path(&dir, &src, width),
        };
        if let Some(dst) = dst {
            let ok = !dst.exists()
                && match url {
                    Some(url) => generate_remote(url, &dst, width).is_ok(),
                    None => generate(&src, &dst, width).is_ok(),
                };
            if ok {
                made += 1;
                // Swap finished art in while the rest is still being made.
                if made % 40 == 0 {
                    let _ = app.emit("thumbs-updated", made);
                }
            }
        }
    }
    if made > 0 {
        let _ = app.emit("thumbs-updated", made);
    }
}

/// The cached thumbnail for a local image or an https URL (downloaded once and
/// kept on disk), or the original while it is still being made.
pub fn cached_or_queue(app: &AppHandle, path: &str, width: u32) -> String {
    if path.is_empty() || (is_remote_or_inline(path) && !path.starts_with("https://")) {
        return path.to_string();
    }
    let src = PathBuf::from(path);
    let Some(dir) = cache_dir(app) else {
        return path.to_string();
    };
    let dst = if path.starts_with("https://") {
        let dst = remote_thumb_path(&dir, path, width);
        if dst.with_extension("miss").exists() {
            return path.to_string();
        }
        dst
    } else {
        if src.starts_with(&dir) || !src.is_file() {
            return path.to_string();
        }
        let Some(dst) = thumb_path(&dir, &src, width) else {
            return path.to_string();
        };
        dst
    };
    if dst.exists() {
        return dst.to_string_lossy().to_string();
    }

    let mut q = queue().lock().unwrap_or_else(|e| e.into_inner());
    if q.queued.insert(src.clone()) {
        q.pending.push((src, width));
    }
    if !q.worker_running {
        q.worker_running = true;
        let handle = app.clone();
        std::thread::spawn(move || run_worker(handle));
    }
    path.to_string()
}

/// Width of the still frame shown for a clip in the Clips grid.
pub const CLIP_WIDTH: u32 = 480;

/// One ffmpeg at a time: opening the Clips view must not start one per clip.
static CLIP_THUMB_LOCK: Mutex<()> = Mutex::new(());

/// A JPEG still of a clip, extracted once with ffmpeg and cached.
///
/// The grid used a muted `<video>` per clip as its thumbnail. On Linux every one
/// of them starts a GStreamer pipeline inside WebKitGTK's web process, and with
/// a screen of clips (or a codec its decoder chokes on) that process dies,
/// which blanks the whole UI while the window stays open. An `<img>` avoids it.
#[tauri::command]
pub async fn clip_thumbnail(app: AppHandle, path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let captures = crate::capture::captures_dir(&app)?;
    let src_canon = fs::canonicalize(&src).map_err(|e| e.to_string())?;
    let captures_canon = fs::canonicalize(&captures).map_err(|e| e.to_string())?;
    if !src_canon.starts_with(&captures_canon) {
        return Err("not a capture".into());
    }
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("clip-thumbs");
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let out = thumb_path(&dir, &src_canon, CLIP_WIDTH)
            .ok_or_else(|| "unreadable clip".to_string())?
            .with_extension("jpg");
        if out.exists() {
            return Ok(out.to_string_lossy().into_owned());
        }
        let _one_at_a_time = CLIP_THUMB_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if out.exists() {
            return Ok(out.to_string_lossy().into_owned());
        }
        let tmp = out.with_extension("tmp.jpg");
        let mut cmd = std::process::Command::new("ffmpeg");
        cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.5", "-i"])
            .arg(&src_canon)
            .args(["-frames:v", "1", "-vf", &format!("scale={CLIP_WIDTH}:-2"), "-q:v", "4"])
            .arg(&tmp)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        crate::platform::no_window(&mut cmd);
        let ok = cmd.status().map(|s| s.success()).unwrap_or(false);
        if !ok || !tmp.exists() {
            let _ = fs::remove_file(&tmp);
            return Err("ffmpeg could not read the clip".into());
        }
        fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
        Ok(out.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generate_downscales_and_keeps_small_images() {
        let root = std::env::temp_dir().join(format!("kuro_thumb_test_{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let big = root.join("big.png");
        image::RgbImage::from_pixel(600, 900, image::Rgb([200, 40, 40])).save(&big).unwrap();
        let out = root.join("out.png");
        generate(&big, &out, 360).unwrap();
        let (w, h) = image::image_dimensions(&out).unwrap();
        assert_eq!((w, h), (360, 540));

        let small = root.join("small.png");
        image::RgbImage::from_pixel(100, 100, image::Rgb([1, 2, 3])).save(&small).unwrap();
        let out2 = root.join("out2.png");
        generate(&small, &out2, 360).unwrap();
        assert_eq!(image::image_dimensions(&out2).unwrap(), (100, 100));
        let _ = fs::remove_dir_all(&root);
    }
}
