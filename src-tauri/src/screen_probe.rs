//! Reads small regions of the screen for auto-clip detection, natively.
//!
//! Before: every 3 s, ffmpeg decoded the last recorded segment and wrote PNG
//! files for OCR (~190 ms of CPU + a process start each time). Now Kuro opens
//! its own Desktop Duplication (the same Windows API as the recorder, never
//! touching the game), copies only the HUD rectangles on the GPU, and reads
//! them 5 times per second: faster detection, a fraction of the CPU, and only
//! a few hundred KB of memory.

/// A region of the screen, as fractions of its width and height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Roi {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// 8-bit grayscale picture.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Gray {
    pub w: u32,
    pub h: u32,
    pub px: Vec<u8>,
}

/// BGRA picture as read from the GPU.
#[derive(Clone, Debug, Default)]
pub struct Bgra {
    pub w: u32,
    pub h: u32,
    pub px: Vec<u8>,
}

/// White text only (bright and unsaturated) turned black on white, like the
/// former ffmpeg `geq` filter: kill feed names sit on red/teal plates.
pub fn white_text(img: &Bgra, threshold: u8) -> Gray {
    let mut px = Vec::with_capacity((img.w * img.h) as usize);
    for c in img.px.chunks_exact(4) {
        let (b, g, r) = (c[0] as f32, c[1] as f32, c[2] as f32);
        let y = 0.299 * r + 0.587 * g + 0.114 * b;
        let cb = 128.0 - 0.168_736 * r - 0.331_264 * g + 0.5 * b;
        let cr = 128.0 + 0.5 * r - 0.418_688 * g - 0.081_312 * b;
        let text = y > threshold as f32 && (cb - 128.0).abs() < 26.0 && (cr - 128.0).abs() < 26.0;
        px.push(if text { 0 } else { 255 });
    }
    Gray { w: img.w, h: img.h, px }
}

/// Luminance with more contrast (banners), optionally halved in size: big
/// banner text reads as well at half size, for a quarter of the OCR time.
pub fn contrast_gray(img: &Bgra, half: bool) -> Gray {
    let step = if half { 2 } else { 1 };
    let (w, h) = (img.w / step, img.h / step);
    let mut px = Vec::with_capacity((w * h) as usize);
    for yy in 0..h {
        for xx in 0..w {
            let i = (((yy * step) * img.w + xx * step) * 4) as usize;
            let (b, g, r) = (img.px[i] as f32, img.px[i + 1] as f32, img.px[i + 2] as f32);
            let y = 0.299 * r + 0.587 * g + 0.114 * b;
            px.push(((y - 128.0) * 1.45 + 128.0 + 12.75).clamp(0.0, 255.0) as u8);
        }
    }
    Gray { w, h, px }
}

/// Bilinear upscale: kill-feed names are small and OCR misses short ones.
pub fn upscale(img: &Gray, factor: u32) -> Gray {
    let (w, h) = (img.w * factor, img.h * factor);
    let mut px = vec![0u8; (w * h) as usize];
    let at = |x: u32, y: u32| img.px[(y.min(img.h - 1) * img.w + x.min(img.w - 1)) as usize] as f32;
    for y in 0..h {
        let fy = (y as f32 + 0.5) / factor as f32 - 0.5;
        let y0 = fy.floor().max(0.0) as u32;
        let ty = (fy - y0 as f32).clamp(0.0, 1.0);
        for x in 0..w {
            let fx = (x as f32 + 0.5) / factor as f32 - 0.5;
            let x0 = fx.floor().max(0.0) as u32;
            let tx = (fx - x0 as f32).clamp(0.0, 1.0);
            let top = at(x0, y0) * (1.0 - tx) + at(x0 + 1, y0) * tx;
            let bottom = at(x0, y0 + 1) * (1.0 - tx) + at(x0 + 1, y0 + 1) * tx;
            px[(y * w + x) as usize] = (top * (1.0 - ty) + bottom * ty) as u8;
        }
    }
    Gray { w, h, px }
}

/// Black pixels in a thresholded picture (0 = nothing written there).
pub fn ink(img: &Gray) -> usize {
    img.px.iter().filter(|p| **p < 128).count()
}

/// Share of pixels that changed between two thresholded pictures of the same region.
pub fn changed(a: &Gray, b: &Gray) -> f32 {
    if a.w != b.w || a.h != b.h || a.px.is_empty() {
        return 1.0;
    }
    let diff = a.px.iter().zip(&b.px).filter(|(x, y)| (**x < 128) != (**y < 128)).count();
    diff as f32 / a.px.len() as f32
}

#[cfg(target_os = "windows")]
pub use native::Probe;

#[cfg(target_os = "windows")]
mod native {
    use super::{Bgra, Roi};
    use windows::core::Interface;
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX, D3D11_CPU_ACCESS_READ,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION,
        D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    };
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication, IDXGIResource,
        DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
    };
    use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTOPRIMARY};
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    pub struct Probe {
        device: ID3D11Device,
        ctx: ID3D11DeviceContext,
        dup: IDXGIOutputDuplication,
        width: u32,
        height: u32,
        /// Staging textures reused per region size.
        staging: Vec<((u32, u32), ID3D11Texture2D)>,
        /// Last full frame copy kept on the GPU, so a region can be read even
        /// when the screen did not change since the last call.
        last: Option<ID3D11Texture2D>,
    }

    impl Probe {
        /// Duplicates the monitor showing the foreground window (the game),
        /// on the GPU driving it (hybrid laptops: usually the integrated one).
        pub fn open() -> windows::core::Result<Self> {
            unsafe {
                let monitor = MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY);
                let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
                let mut chosen: Option<(IDXGIAdapter1, IDXGIOutput1)> = None;
                let mut i = 0;
                while let Ok(adapter) = factory.EnumAdapters1(i) {
                    let mut j = 0;
                    while let Ok(output) = adapter.EnumOutputs(j) {
                        let desc = output.GetDesc()?;
                        let out1: IDXGIOutput1 = output.cast()?;
                        if desc.Monitor == monitor {
                            chosen = Some((adapter.clone(), out1));
                            break;
                        }
                        if chosen.is_none() && desc.AttachedToDesktop.as_bool() {
                            chosen = Some((adapter.clone(), out1));
                        }
                        j += 1;
                    }
                    i += 1;
                }
                let (adapter, output) = chosen.ok_or_else(|| windows::core::Error::from_hresult(windows::Win32::Foundation::E_FAIL))?;
                let mut device = None;
                let mut ctx = None;
                D3D11CreateDevice(
                    &adapter,
                    D3D_DRIVER_TYPE_UNKNOWN,
                    HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    None,
                    D3D11_SDK_VERSION,
                    Some(&mut device),
                    None,
                    Some(&mut ctx),
                )?;
                let device = device.ok_or_else(|| windows::core::Error::from_hresult(windows::Win32::Foundation::E_FAIL))?;
                let ctx = ctx.ok_or_else(|| windows::core::Error::from_hresult(windows::Win32::Foundation::E_FAIL))?;
                // DuplicateOutput1 (what ffmpeg's ddagrab uses) works with Windows'
                // color management / HDR, where the legacy call never gets a frame.
                // It needs per-monitor DPI awareness on this thread.
                let _ = windows::Win32::UI::HiDpi::SetThreadDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
                let dup = match output.cast::<windows::Win32::Graphics::Dxgi::IDXGIOutput5>() {
                    Ok(out5) => out5
                        .DuplicateOutput1(&device, 0, &[DXGI_FORMAT_B8G8R8A8_UNORM])
                        .or_else(|_| output.DuplicateOutput(&device))?,
                    Err(_) => output.DuplicateOutput(&device)?,
                };
                let desc = dup.GetDesc();
                Ok(Self { device, ctx, dup, width: desc.ModeDesc.Width, height: desc.ModeDesc.Height, staging: Vec::new(), last: None })
            }
        }

        #[cfg_attr(not(test), allow(dead_code))]
        pub fn size(&self) -> (u32, u32) {
            (self.width, self.height)
        }

        fn staging_for(&mut self, w: u32, h: u32) -> windows::core::Result<ID3D11Texture2D> {
            if let Some((_, t)) = self.staging.iter().find(|(s, _)| *s == (w, h)) {
                return Ok(t.clone());
            }
            let desc = D3D11_TEXTURE2D_DESC {
                Width: w,
                Height: h,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                Usage: D3D11_USAGE_STAGING,
                BindFlags: 0,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                MiscFlags: 0,
            };
            let mut tex = None;
            unsafe { self.device.CreateTexture2D(&desc, None, Some(&mut tex))? };
            let tex = tex.ok_or_else(|| windows::core::Error::from_hresult(windows::Win32::Foundation::E_FAIL))?;
            self.staging.push(((w, h), tex.clone()));
            Ok(tex)
        }

        /// Takes in the newest desktop frame (if any) into a GPU copy.
        /// Err: the duplication was lost (resolution change, UAC…): reopen.
        pub fn refresh(&mut self) -> windows::core::Result<()> {
            unsafe {
                let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
                let mut res: Option<IDXGIResource> = None;
                // The very first frame may take a moment; later ones are polled.
                let timeout = if self.last.is_none() { 500 } else { 0 };
                let acquired = self.dup.AcquireNextFrame(timeout, &mut info, &mut res);
                if std::env::var_os("KURO_PROBE_DEBUG").is_some() {
                    eprintln!("acquire {:?} present {} frames {} res {}", acquired.as_ref().err().map(|e| e.code()), info.LastPresentTime, info.AccumulatedFrames, res.is_some());
                }
                match acquired {
                    Ok(()) => {}
                    Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => return Ok(()),
                    Err(e) => return Err(e),
                }
                let result = (|| -> windows::core::Result<()> {
                    // Only the mouse moved: the picture is unchanged (unless we have none yet).
                    if info.LastPresentTime == 0 && self.last.is_some() {
                        return Ok(());
                    }
                    let Some(res) = res else { return Ok(()) };
                    let frame: ID3D11Texture2D = res.cast()?;
                    if self.last.is_none() {
                        let mut desc = D3D11_TEXTURE2D_DESC::default();
                        frame.GetDesc(&mut desc);
                        desc.Usage = windows::Win32::Graphics::Direct3D11::D3D11_USAGE_DEFAULT;
                        desc.BindFlags = 0;
                        desc.CPUAccessFlags = 0;
                        desc.MiscFlags = 0;
                        let mut tex = None;
                        self.device.CreateTexture2D(&desc, None, Some(&mut tex))?;
                        self.last = tex;
                    }
                    if let Some(last) = &self.last {
                        self.ctx.CopyResource(last, &frame);
                    }
                    Ok(())
                })();
                let _ = self.dup.ReleaseFrame();
                result
            }
        }

        /// Reads one region of the latest frame (copied on the GPU, then only
        /// that rectangle comes back to the CPU).
        pub fn read(&mut self, roi: Roi) -> windows::core::Result<Option<Bgra>> {
            let Some(last) = self.last.clone() else { return Ok(None) };
            let x = ((roi.x * self.width as f32) as u32).min(self.width - 1);
            let y = ((roi.y * self.height as f32) as u32).min(self.height - 1);
            let w = ((roi.w * self.width as f32) as u32).clamp(1, self.width - x);
            let h = ((roi.h * self.height as f32) as u32).clamp(1, self.height - y);
            let staging = self.staging_for(w, h)?;
            unsafe {
                let bx = D3D11_BOX { left: x, top: y, front: 0, right: x + w, bottom: y + h, back: 1 };
                self.ctx.CopySubresourceRegion(&staging, 0, 0, 0, 0, &last, 0, Some(&bx));
                let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
                self.ctx.Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
                let mut px = Vec::with_capacity((w * h * 4) as usize);
                let src = mapped.pData as *const u8;
                for row in 0..h as usize {
                    let line = std::slice::from_raw_parts(src.add(row * mapped.RowPitch as usize), (w * 4) as usize);
                    px.extend_from_slice(line);
                }
                self.ctx.Unmap(&staging, 0);
                Ok(Some(Bgra { w, h, px }))
            }
        }
    }

    // Used from the OCR worker thread only.
    unsafe impl Send for Probe {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bgra(w: u32, h: u32, f: impl Fn(u32, u32) -> [u8; 4]) -> Bgra {
        let mut px = Vec::new();
        for y in 0..h {
            for x in 0..w {
                px.extend_from_slice(&f(x, y));
            }
        }
        Bgra { w, h, px }
    }

    #[test]
    fn white_text_keeps_only_white_letters() {
        // White text on a red plate and on a teal plate; red/teal stay white paper.
        let img = bgra(4, 1, |x, _| match x {
            0 => [250, 250, 250, 255], // white letter
            1 => [40, 40, 220, 255],   // red plate
            2 => [190, 210, 60, 255],  // teal plate
            _ => [255, 255, 255, 255],
        });
        assert_eq!(white_text(&img, 170).px, vec![0, 255, 255, 0]);
        let g = Gray { w: 2, h: 1, px: vec![0, 255] };
        let up = upscale(&g, 3);
        assert_eq!((up.w, up.h, up.px[0], up.px[5]), (6, 3, 0, 255));
        assert_eq!(ink(&g), 1);
        assert_eq!(changed(&g, &g), 0.0);
        assert_eq!(contrast_gray(&bgra(4, 4, |_, _| [128, 128, 128, 255]), true).w, 2);
    }

    /// On this PC: `cargo test -- --ignored probe_live --nocapture`
    #[cfg(target_os = "windows")]
    #[test]
    #[ignore]
    fn probe_live() {
        unsafe {
            use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
            let f: IDXGIFactory1 = CreateDXGIFactory1().unwrap();
            let mut i = 0;
            while let Ok(a) = f.EnumAdapters1(i) {
                let d = a.GetDesc1().unwrap();
                let name = String::from_utf16_lossy(&d.Description).trim_end_matches('\0').to_string();
                let mut j = 0;
                while let Ok(o) = a.EnumOutputs(j) {
                    let od = o.GetDesc().unwrap();
                    println!("OUTPUT adapter {i} {name} / output {j}: {:?} attached {}", od.DesktopCoordinates, od.AttachedToDesktop.as_bool());
                    j += 1;
                }
                i += 1;
            }
        }
        let mut p = Probe::open().expect("duplication");
        let roi = Roi { x: 0.68, y: 0.07, w: 0.32, h: 0.24 };
        let t = std::time::Instant::now();
        let mut read = 0;
        for _ in 0..25 {
            p.refresh().unwrap();
            if let Some(img) = p.read(roi).unwrap() {
                let g = white_text(&img, 170);
                std::hint::black_box(upscale(&g, 3));
                read += 1;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        let busy = t.elapsed().as_secs_f64() - 25.0 * 0.2;
        println!("PROBE {:?}: {read}/25 regions read, {:.1} ms of work per tick", p.size(), busy * 1000.0 / 25.0);
    }
}

#[cfg(test)]
mod bench {
    use super::*;

    /// CPU per probe tick on 1080p-sized regions: `cargo test --release -- --ignored probe_cost --nocapture`
    #[test]
    #[ignore]
    fn probe_cost() {
        let mk = |w: u32, h: u32| Bgra { w, h, px: (0..w * h * 4).map(|i| (i * 31 % 251) as u8).collect() };
        let feed = mk(614, 259);
        let hud = mk(1344, 562);
        let n = 200;
        let t = std::time::Instant::now();
        let mut prev = Gray::default();
        for _ in 0..n {
            let a = white_text(&feed, 170);
            std::hint::black_box(changed(&prev, &a));
            std::hint::black_box(ink(&a));
            prev = a;
        }
        let gate = t.elapsed() / n;
        let t = std::time::Instant::now();
        for _ in 0..n {
            std::hint::black_box(upscale(&white_text(&feed, 190), 3));
        }
        let up = t.elapsed() / n;
        let t = std::time::Instant::now();
        let mut g = Gray::default();
        for _ in 0..n {
            g = contrast_gray(&hud, true);
        }
        let hud_prep = t.elapsed() / n;
        let t = std::time::Instant::now();
        let text = crate::ocr::ocr_gray_text(&g);
        let hud_ocr = t.elapsed();
        println!("COST feed gate {gate:?} (5/s) | feed changed: threshold+upscale {up:?} x2 + OCR | hud prep {hud_prep:?} + OCR {hud_ocr:?} ({} chars) every 1.5 s", text.map(|s| s.len()).unwrap_or(0));
    }
}
