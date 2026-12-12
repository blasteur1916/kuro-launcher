//! Small secrets kept in settings.json (the Streamable password).
//!
//! Windows: encrypted with DPAPI, so only this Windows user can read it.
//! Elsewhere: stored hex-encoded only; settings.json sits in the user's
//! private app-data folder.

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

#[cfg(target_os = "windows")]
pub fn protect(plain: &str) -> Option<String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CRYPT_INTEGER_BLOB};
    let mut data = plain.as_bytes().to_vec();
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_mut_ptr() };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(&input, None, None, None, None, 0, &mut output).ok()?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(HLOCAL(output.pbData.cast()));
        Some(format!("dpapi:{}", to_hex(&bytes)))
    }
}

#[cfg(target_os = "windows")]
pub fn unprotect(stored: &str) -> Option<String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    let mut data = from_hex(stored.strip_prefix("dpapi:")?)?;
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_mut_ptr() };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(&input, None, None, None, None, 0, &mut output).ok()?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(HLOCAL(output.pbData.cast()));
        String::from_utf8(bytes).ok()
    }
}

#[cfg(not(target_os = "windows"))]
pub fn protect(plain: &str) -> Option<String> {
    Some(format!("hex:{}", to_hex(plain.as_bytes())))
}

#[cfg(not(target_os = "windows"))]
pub fn unprotect(stored: &str) -> Option<String> {
    String::from_utf8(from_hex(stored.strip_prefix("hex:")?)?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_round_trips() {
        let stored = protect("p@ss wörd").unwrap();
        assert!(!stored.contains("p@ss"));
        assert_eq!(unprotect(&stored).as_deref(), Some("p@ss wörd"));
        assert_eq!(unprotect("garbage"), None);
    }
}
