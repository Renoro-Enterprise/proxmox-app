use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};

/// Der verbundene Server. Das Secret bekommt die Oberfläche nie zu sehen.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Login {
    pub server: String,
    pub token_id: String,
    pub secret: String,
    /// Nur gesetzt, wenn der Server kein öffentlich gültiges Zertifikat hat.
    pub fingerprint: Option<String>,
}

pub struct Settings(PathBuf);

impl Settings {
    pub fn new(folder: PathBuf) -> Self {
        Self(folder.join("app.json"))
    }

    pub fn load(&self) -> Option<Login> {
        let login: Login = serde_json::from_slice(&fs::read(&self.0).ok()?).ok()?;
        Some(Login { secret: protect::open(&login.secret)?, ..login })
    }

    pub fn save(&self, login: &Login) -> Result<(), String> {
        let secret = protect::seal(&login.secret).ok_or("Das Secret ließ sich nicht sicher speichern.")?;
        let write = || -> std::io::Result<()> {
            fs::create_dir_all(self.0.parent().unwrap())?;
            let draft = self.0.with_extension("tmp");
            fs::write(&draft, serde_json::to_vec(&Login { secret, ..login.clone() })?)?;
            fs::rename(draft, &self.0)
        };
        write().map_err(|e| format!("Die Einstellungen ließen sich nicht speichern: {e}"))
    }

    pub fn clear(&self) -> Result<(), String> {
        match fs::remove_file(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Die Anmeldung ließ sich nicht löschen: {e}")),
            _ => Ok(()),
        }
    }
}

/// Windows verschlüsselt das Secret für den angemeldeten Benutzer (DPAPI).
#[cfg(windows)]
mod protect {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };

    fn run(input: &[u8], seal: bool) -> Option<Vec<u8>> {
        let source = CRYPT_INTEGER_BLOB { cbData: input.len().try_into().ok()?, pbData: input.as_ptr().cast_mut() };
        let mut result = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        let none = std::ptr::null_mut();
        // SAFETY: Beide Strukturen leben während des Aufrufs. Den Ergebnispuffer legt Windows an, er wird kopiert und freigegeben.
        unsafe {
            let ok = if seal {
                CryptProtectData(&source, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut result)
            } else {
                CryptUnprotectData(&source, none, std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut result)
            };
            if ok == 0 || result.pbData.is_null() {
                return None;
            }
            let copy = std::slice::from_raw_parts(result.pbData, result.cbData as usize).to_vec();
            LocalFree(result.pbData.cast());
            Some(copy)
        }
    }

    pub fn seal(secret: &str) -> Option<String> {
        Some(STANDARD.encode(run(secret.as_bytes(), true)?))
    }

    pub fn open(stored: &str) -> Option<String> {
        String::from_utf8(run(&STANDARD.decode(stored).ok()?, false)?).ok()
    }
}

/// Auf Android liegt die Datei im privaten Speicher der App, Sicherungen sind abgeschaltet.
#[cfg(not(windows))]
mod protect {
    pub fn seal(secret: &str) -> Option<String> { Some(secret.into()) }
    pub fn open(stored: &str) -> Option<String> { Some(stored.into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_survives_restart_sealed_and_can_be_removed() {
        let folder = std::env::temp_dir().join(format!("proxmox-app-test-{}", std::process::id()));
        let settings = Settings::new(folder.clone());
        assert_eq!(settings.load(), None);
        settings.clear().unwrap();
        let login = Login { server: "https://pve.local:8006".into(), token_id: "a@pam!app".into(), secret: "geheim-123".into(), fingerprint: Some("AB:CD".into()) };
        settings.save(&login).unwrap();
        if cfg!(windows) {
            assert!(!fs::read_to_string(folder.join("app.json")).unwrap().contains("geheim"));
        }
        assert_eq!(Settings::new(folder.clone()).load(), Some(login));
        settings.clear().unwrap();
        assert_eq!(settings.load(), None);
        fs::remove_dir_all(folder).unwrap();
    }
}
