//! Proxmox kommt mit einem selbst ausgestellten Zertifikat. Statt die Prüfung abzuschalten, zeigt die App
//! beim ersten Verbinden den Fingerabdruck. Danach gilt nur noch genau dieses Zertifikat.

use std::sync::{Arc, Mutex};

use rustls::{
    client::{
        danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
        WebPkiServerVerifier,
    },
    crypto::CryptoProvider,
    pki_types::{CertificateDer, ServerName, UnixTime},
    CertificateError, ClientConfig, DigitallySignedStruct, Error, RootCertStore, SignatureScheme,
};
use sha2::{Digest, Sha256};

/// aws-lc-rs wäre der neuere Unterbau, braucht für Android aber eine eigene C-Werkzeugkette.
#[allow(deprecated)]
pub fn provider() -> Arc<CryptoProvider> {
    rustls::crypto::ring::default_provider().into()
}

/// Dieselbe Schreibweise wie in Proxmox unter Knoten, Zertifikate.
pub fn fingerprint(cert: &[u8]) -> String {
    Sha256::digest(cert).iter().map(|byte| format!("{byte:02X}")).collect::<Vec<_>>().join(":")
}

#[derive(Debug)]
pub struct Trust {
    pinned: Option<String>,
    /// Das zuletzt abgelehnte Zertifikat, damit die App danach fragen kann.
    refused: Mutex<Option<String>>,
    public: Arc<WebPkiServerVerifier>,
}

impl Trust {
    pub fn new(pinned: Option<String>) -> Arc<Self> {
        let roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
        let public = WebPkiServerVerifier::builder_with_provider(roots.into(), provider()).build().expect("Wurzelzertifikate sind eingebaut");
        Arc::new(Self { pinned, refused: Mutex::new(None), public })
    }

    pub fn refused(&self) -> Option<String> {
        self.refused.lock().unwrap().clone()
    }

    pub fn config(self: &Arc<Self>) -> ClientConfig {
        ClientConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions()
            .expect("TLS ist eingebaut")
            .dangerous()
            .with_custom_certificate_verifier(self.clone())
            .with_no_client_auth()
    }
}

impl ServerCertVerifier for Trust {
    fn verify_server_cert(&self, cert: &CertificateDer<'_>, chain: &[CertificateDer<'_>], name: &ServerName<'_>, ocsp: &[u8], now: UnixTime) -> Result<ServerCertVerified, Error> {
        let seen = fingerprint(cert);
        if self.pinned.as_ref() == Some(&seen) {
            return Ok(ServerCertVerified::assertion());
        }
        self.public.verify_server_cert(cert, chain, name, ocsp, now).map_err(|_| {
            *self.refused.lock().unwrap() = Some(seen);
            Error::InvalidCertificate(CertificateError::ApplicationVerificationFailure)
        })
    }

    // Der Server muss immer beweisen, dass ihm der Schlüssel zum Zertifikat gehört.
    fn verify_tls12_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        self.public.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        self.public.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.public.supported_verify_schemes()
    }
}
