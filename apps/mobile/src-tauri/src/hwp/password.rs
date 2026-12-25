//! Opening and re-locking password-protected HWP and HWPX documents.
//!
//! A port of the desktop editor's `apps/hwp/src/main/hwpx-password.ts` and
//! `hwp5-password.ts`: the file's own password envelope is taken off or put back
//! without serializing a document model, so the parts in between stay as they are.
//! Plaintext lives only in this process and in the work folder; the password never
//! reaches logs, errors, or the WebView beyond the prompt that asked for it.

use crate::storage::MobileDocFormat;
use aes::Aes128;
use aes::Aes256;
use aes::cipher::{BlockDecryptMut, BlockEncrypt, BlockEncryptMut, KeyInit, KeyIvInit};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use flate2::Compression;
use flate2::read::{DeflateDecoder, DeflateEncoder};
use quick_xml::events::{BytesEnd, BytesStart, Event};
use quick_xml::{Reader, Writer};
use rand::RngCore;
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read, Write};
use zeroize::{Zeroize, Zeroizing};

/// What a file's password envelope looks like.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HwpPasswordKind {
    Plain,
    Protected,
    /// Distribution documents, other encryption versions, or a manifest this code cannot read.
    Unsupported,
}

/// Why a password transform did not produce a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HwpPasswordError {
    /// The password did not open the document (or the encrypted part is damaged).
    WrongPassword,
    /// The document uses a protection this code does not handle.
    Unsupported,
}

/// A document password kept for the life of one open session. Its text is wiped when dropped
/// and never printed.
#[derive(Clone)]
pub struct HwpPassword(Zeroizing<String>);

impl HwpPassword {
    pub fn new(password: String) -> Self {
        Self(Zeroizing::new(password))
    }

    fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for HwpPassword {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("HwpPassword(..)")
    }
}

pub fn hwp_password_kind(bytes: &[u8], format: MobileDocFormat) -> HwpPasswordKind {
    match format {
        MobileDocFormat::Hwp => hwp5_kind(bytes),
        MobileDocFormat::Hwpx => hwpx_kind(bytes),
        _ => HwpPasswordKind::Unsupported,
    }
}

/// Takes the password envelope off a protected document.
pub fn unlock_hwp(
    bytes: &[u8],
    format: MobileDocFormat,
    password: &HwpPassword,
) -> Result<Vec<u8>, HwpPasswordError> {
    match format {
        MobileDocFormat::Hwp => hwp5_transform(bytes, password.as_str(), false),
        MobileDocFormat::Hwpx => hwpx_unlock(bytes, password.as_str()),
        _ => Err(HwpPasswordError::Unsupported),
    }
}

/// Puts a password envelope on a plain document.
pub fn lock_hwp(
    bytes: &[u8],
    format: MobileDocFormat,
    password: &HwpPassword,
) -> Result<Vec<u8>, HwpPasswordError> {
    match format {
        MobileDocFormat::Hwp => hwp5_transform(bytes, password.as_str(), true),
        MobileDocFormat::Hwpx => hwpx_lock(bytes, password.as_str()),
        _ => Err(HwpPasswordError::Unsupported),
    }
}

// ---------------------------------------------------------------------------------------------
// HWPX: the ODF manifest envelope (AES-256-CBC, PBKDF2, SHA-256 start key, per part).

const MANIFEST: &str = "META-INF/manifest.xml";
const MANIFEST_NS: &str = "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0";
const AES256_CBC: &str = "http://www.w3.org/2001/04/xmlenc#aes256-cbc";
const SHA256_URI: &str = "http://www.w3.org/2000/09/xmldsig#sha256";
const MAX_MANIFEST: u64 = 4 * 1024 * 1024;
const MAX_TOTAL_PLAIN: u64 = 512 * 1024 * 1024;
const MAX_PART_CIPHERTEXT: u64 = 512 * 1024 * 1024;
const MAX_PACKAGE_ITERATIONS: u64 = 20_000_000;
const MAX_ENTRY_ITERATIONS: u32 = 1_000_000;
const LOCK_ITERATIONS: u32 = 1024;

#[derive(Debug, Clone)]
struct EntryCrypto {
    iterations: u32,
    salt: Vec<u8>,
    iv: [u8; 16],
    digest: [u8; 32],
}

/// What the manifest says about each part.
#[derive(Debug, Default)]
struct ManifestInfo {
    /// Every `file-entry` path, in order.
    entries: Vec<String>,
    /// The entries that carry `encryption-data`, with their parameters.
    encrypted: BTreeMap<String, EntryCrypto>,
}

fn local_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|b| *b == b':') {
        Some(at) => &raw[at + 1..],
        None => raw,
    }
}

fn attr_of(start: &BytesStart<'_>, name: &str) -> Option<String> {
    for attr in start.attributes().flatten() {
        if local_name(attr.key.as_ref()) == name.as_bytes() {
            return attr.unescape_value().ok().map(|v| v.into_owned());
        }
    }
    None
}

fn read_manifest_xml(bytes: &[u8]) -> Option<String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let entry = archive.by_name(MANIFEST).ok()?;
    if entry.size() > MAX_MANIFEST {
        return None;
    }
    let mut raw = Vec::new();
    entry.take(MAX_MANIFEST + 1).read_to_end(&mut raw).ok()?;
    if raw.len() as u64 > MAX_MANIFEST {
        return None;
    }
    let xml = String::from_utf8(raw).ok()?;
    if xml.to_ascii_lowercase().contains("<!doctype") {
        return None;
    }
    Some(xml)
}

fn decode_b64(value: Option<String>) -> Option<Vec<u8>> {
    B64.decode(value?.trim()).ok()
}

/// Reads a manifest. `None` when it is not one this code understands; an error when an
/// encrypted entry uses parameters other than the ones Hancom writes.
fn parse_manifest(xml: &str) -> Result<Option<ManifestInfo>, HwpPasswordError> {
    let mut reader = Reader::from_str(xml);
    let mut info = ManifestInfo::default();
    let mut saw_root = false;
    let mut entry_path: Option<String> = None;
    // attributes of the current entry's encryption-data and its children
    let mut encryption: Option<BTreeMap<&'static str, String>> = None;
    let mut depth = 0usize;
    loop {
        let event = match reader.read_event() {
            Ok(event) => event,
            Err(_) => return Ok(None),
        };
        let (start, is_empty) = match &event {
            Event::Start(start) => (Some(start.clone()), false),
            Event::Empty(start) => (Some(start.clone()), true),
            Event::End(end) => {
                depth = depth.saturating_sub(1);
                match local_name(end.name().as_ref()) {
                    b"file-entry" => finish_entry(&mut info, entry_path.take(), encryption.take())?,
                    _ => {}
                }
                continue;
            }
            Event::DocType(_) => return Ok(None),
            Event::Eof => break,
            _ => continue,
        };
        let Some(start) = start else { continue };
        let name = local_name(start.name().as_ref()).to_vec();
        if depth == 0 {
            if name != b"manifest" || !declares_manifest_ns(&start) {
                return Ok(None);
            }
            saw_root = true;
        }
        if !is_empty {
            depth += 1;
        }
        match name.as_slice() {
            b"file-entry" => {
                let path = attr_of(&start, "full-path").unwrap_or_default();
                if path.is_empty() || info.entries.contains(&path) {
                    return Err(HwpPasswordError::Unsupported);
                }
                info.entries.push(path.clone());
                if is_empty {
                    finish_entry(&mut info, Some(path), None)?;
                } else {
                    entry_path = Some(path);
                }
            }
            b"encryption-data" if entry_path.is_some() => {
                let mut map = BTreeMap::new();
                for key in ["checksum-type", "checksum"] {
                    if let Some(v) = attr_of(&start, key) {
                        map.insert(key, v);
                    }
                }
                map.insert("present", String::new());
                encryption = Some(map);
            }
            b"algorithm" => {
                if let Some(map) = encryption.as_mut() {
                    for key in ["algorithm-name", "initialisation-vector"] {
                        if let Some(v) = attr_of(&start, key) {
                            map.insert(key, v);
                        }
                    }
                }
            }
            b"key-derivation" => {
                if let Some(map) = encryption.as_mut() {
                    for key in ["key-size", "iteration-count", "salt"] {
                        if let Some(v) = attr_of(&start, key) {
                            map.insert(key, v);
                        }
                    }
                }
            }
            b"start-key-generation" => {
                if let Some(map) = encryption.as_mut() {
                    if let Some(v) = attr_of(&start, "start-key-generation-name") {
                        map.insert("start-key-generation-name", v);
                    }
                    if let Some(v) = attr_of(&start, "key-size") {
                        map.insert("start-key-size", v);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(saw_root.then_some(info))
}

fn declares_manifest_ns(root: &BytesStart<'_>) -> bool {
    root.attributes().flatten().any(|attr| {
        let key = attr.key.as_ref();
        (key == b"xmlns" || key.starts_with(b"xmlns:"))
            && attr.unescape_value().is_ok_and(|v| v == MANIFEST_NS)
    })
}

fn finish_entry(
    info: &mut ManifestInfo,
    path: Option<String>,
    encryption: Option<BTreeMap<&'static str, String>>,
) -> Result<(), HwpPasswordError> {
    let (Some(path), Some(map)) = (path, encryption) else {
        return Ok(());
    };
    let unsupported = HwpPasswordError::Unsupported;
    let get = |key: &str| map.get(key).cloned();
    if get("algorithm-name").as_deref() != Some(AES256_CBC)
        || get("start-key-generation-name").as_deref() != Some(SHA256_URI)
        || get("key-size").as_deref().map(str::trim) != Some("32")
        || !get("checksum-type").is_some_and(|v| v.ends_with("#sha256-1k"))
    {
        return Err(unsupported);
    }
    let iterations: u32 = get("iteration-count")
        .and_then(|v| v.trim().parse().ok())
        .ok_or(unsupported)?;
    let iv = decode_b64(get("initialisation-vector")).ok_or(unsupported)?;
    let salt = decode_b64(get("salt")).ok_or(unsupported)?;
    let digest = decode_b64(get("checksum")).ok_or(unsupported)?;
    if !(1..=MAX_ENTRY_ITERATIONS).contains(&iterations)
        || iv.len() != 16
        || salt.is_empty()
        || salt.len() > 1024
        || digest.len() != 32
    {
        return Err(unsupported);
    }
    info.encrypted.insert(
        path,
        EntryCrypto {
            iterations,
            salt,
            iv: iv.try_into().map_err(|_| unsupported)?,
            digest: digest.try_into().map_err(|_| unsupported)?,
        },
    );
    Ok(())
}

fn hwpx_kind(bytes: &[u8]) -> HwpPasswordKind {
    let Some(xml) = read_manifest_xml(bytes) else {
        return HwpPasswordKind::Unsupported;
    };
    match parse_manifest(&xml) {
        Ok(Some(info)) if info.encrypted.is_empty() => HwpPasswordKind::Plain,
        Ok(Some(_)) => HwpPasswordKind::Protected,
        _ => HwpPasswordKind::Unsupported,
    }
}

fn start_key(password: &str) -> Zeroizing<[u8; 32]> {
    Zeroizing::new(Sha256::digest(password.as_bytes()).into())
}

fn checksum_1k(plain: &[u8]) -> [u8; 32] {
    Sha256::digest(&plain[..plain.len().min(1024)]).into()
}

fn inflate_bounded(raw: &[u8], limit: u64) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    DeflateDecoder::new(raw)
        .take(limit.saturating_add(1))
        .read_to_end(&mut out)
        .ok()?;
    (out.len() as u64 <= limit).then_some(out)
}

fn deflate(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    DeflateEncoder::new(data, Compression::default())
        .read_to_end(&mut out)
        .expect("deflating into memory does not fail");
    out
}

type Aes256CbcDec = cbc::Decryptor<Aes256>;
type Aes256CbcEnc = cbc::Encryptor<Aes256>;

fn unlock_part(
    meta: &EntryCrypto,
    ciphertext: &[u8],
    key: &[u8; 32],
    limit: u64,
) -> Result<Vec<u8>, HwpPasswordError> {
    if ciphertext.is_empty() || ciphertext.len() % 16 != 0 || limit == 0 {
        return Err(HwpPasswordError::WrongPassword);
    }
    // The manifest does not name the PBKDF2 PRF; Hancom has used both.
    for sha256 in [false, true] {
        let mut derived = Zeroizing::new([0u8; 32]);
        if sha256 {
            pbkdf2::pbkdf2_hmac::<Sha256>(key, &meta.salt, meta.iterations, &mut *derived);
        } else {
            pbkdf2::pbkdf2_hmac::<Sha1>(key, &meta.salt, meta.iterations, &mut *derived);
        }
        let mut raw = Zeroizing::new(ciphertext.to_vec());
        let Ok(decryptor) = Aes256CbcDec::new_from_slices(&*derived, &meta.iv) else {
            continue;
        };
        if decryptor
            .decrypt_padded_mut::<cbc::cipher::block_padding::NoPadding>(&mut raw)
            .is_err()
        {
            continue;
        }
        if let Some(plain) = inflate_bounded(&raw, limit)
            && checksum_1k(&plain) == meta.digest
        {
            return Ok(plain);
        }
    }
    Err(HwpPasswordError::WrongPassword)
}

fn lock_part(plain: &[u8], key: &[u8; 32]) -> (Vec<u8>, EntryCrypto) {
    let mut rng = rand::thread_rng();
    let mut iv = [0u8; 16];
    let mut salt = [0u8; 16];
    rng.fill_bytes(&mut iv);
    rng.fill_bytes(&mut salt);
    let mut derived = Zeroizing::new([0u8; 32]);
    pbkdf2::pbkdf2_hmac::<Sha1>(key, &salt, LOCK_ITERATIONS, &mut *derived);
    let compressed = deflate(plain);
    let padded_len = compressed.len().div_ceil(16) * 16;
    let mut buffer = vec![0u8; padded_len.max(16)];
    buffer[..compressed.len()].copy_from_slice(&compressed);
    let len = buffer.len();
    let encryptor = Aes256CbcEnc::new_from_slices(&*derived, &iv).expect("fixed key and iv sizes");
    encryptor
        .encrypt_padded_mut::<cbc::cipher::block_padding::NoPadding>(&mut buffer, len)
        .expect("buffer is a whole number of blocks");
    (
        buffer,
        EntryCrypto {
            iterations: LOCK_ITERATIONS,
            salt: salt.to_vec(),
            iv,
            digest: checksum_1k(plain),
        },
    )
}

fn is_document_part(path: &str) -> bool {
    path.starts_with("BinData/")
        || path.starts_with("Chart/")
        || path.starts_with("Preview/")
        || path == "settings.xml"
        || (path.starts_with("Contents/") && path.ends_with(".xml"))
}

/// How each part of the rewritten package is written.
enum PartOut {
    /// Copied byte for byte, compressed data and all.
    Keep,
    /// New content, deflated.
    Deflated(Vec<u8>),
    /// New content, stored (encrypted parts are already compressed).
    Stored(Vec<u8>),
}

fn read_part(
    archive: &mut zip::ZipArchive<Cursor<&[u8]>>,
    index: usize,
    limit: u64,
) -> Option<Vec<u8>> {
    let entry = archive.by_index(index).ok()?;
    let mut out = Vec::new();
    entry
        .take(limit.saturating_add(1))
        .read_to_end(&mut out)
        .ok()?;
    (out.len() as u64 <= limit).then_some(out)
}

fn rewrite_package(
    bytes: &[u8],
    mut parts: BTreeMap<String, PartOut>,
    manifest: String,
) -> Result<Vec<u8>, HwpPasswordError> {
    let unsupported = HwpPasswordError::Unsupported;
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| unsupported)?;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let mut wrote_manifest = false;
    for index in 0..archive.len() {
        let (name, modified) = {
            let entry = archive.by_index_raw(index).map_err(|_| unsupported)?;
            (entry.name().to_string(), entry.last_modified())
        };
        let mut options = zip::write::SimpleFileOptions::default();
        if let Some(modified) = modified {
            options = options.last_modified_time(modified);
        }
        if name == MANIFEST {
            writer
                .start_file(
                    name.as_str(),
                    options.compression_method(zip::CompressionMethod::Deflated),
                )
                .map_err(|_| unsupported)?;
            writer
                .write_all(manifest.as_bytes())
                .map_err(|_| unsupported)?;
            wrote_manifest = true;
            continue;
        }
        match parts.remove(&name).unwrap_or(PartOut::Keep) {
            PartOut::Keep => {
                let entry = archive.by_index_raw(index).map_err(|_| unsupported)?;
                writer.raw_copy_file(entry).map_err(|_| unsupported)?;
            }
            PartOut::Deflated(data) => {
                writer
                    .start_file(
                        name.as_str(),
                        options.compression_method(zip::CompressionMethod::Deflated),
                    )
                    .map_err(|_| unsupported)?;
                writer.write_all(&data).map_err(|_| unsupported)?;
            }
            PartOut::Stored(data) => {
                writer
                    .start_file(
                        name.as_str(),
                        options.compression_method(zip::CompressionMethod::Stored),
                    )
                    .map_err(|_| unsupported)?;
                writer.write_all(&data).map_err(|_| unsupported)?;
            }
        }
    }
    if !wrote_manifest || !parts.is_empty() {
        return Err(unsupported);
    }
    let out = writer.finish().map_err(|_| unsupported)?.into_inner();
    Ok(out)
}

fn hwpx_unlock(bytes: &[u8], password: &str) -> Result<Vec<u8>, HwpPasswordError> {
    let unsupported = HwpPasswordError::Unsupported;
    let xml = read_manifest_xml(bytes).ok_or(unsupported)?;
    let info = parse_manifest(&xml)?.ok_or(unsupported)?;
    if info.encrypted.is_empty() {
        return Err(unsupported);
    }
    let total_iterations: u64 = info.encrypted.values().map(|m| m.iterations as u64).sum();
    if total_iterations > MAX_PACKAGE_ITERATIONS {
        return Err(unsupported);
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| unsupported)?;
    let key = start_key(password);
    let mut remaining = MAX_TOTAL_PLAIN;
    let mut parts = BTreeMap::new();
    for (path, meta) in &info.encrypted {
        let index = archive.index_for_name(path).ok_or(unsupported)?;
        let ciphertext = read_part(&mut archive, index, MAX_PART_CIPHERTEXT).ok_or(unsupported)?;
        let plain = unlock_part(meta, &ciphertext, &key, remaining)?;
        remaining -= plain.len() as u64;
        parts.insert(path.clone(), PartOut::Deflated(plain));
    }
    let manifest = strip_encryption_data(&xml).ok_or(unsupported)?;
    rewrite_package(bytes, parts, manifest)
}

fn hwpx_lock(bytes: &[u8], password: &str) -> Result<Vec<u8>, HwpPasswordError> {
    let unsupported = HwpPasswordError::Unsupported;
    let xml = read_manifest_xml(bytes).ok_or(unsupported)?;
    let info = parse_manifest(&xml)?.ok_or(unsupported)?;
    if !info.encrypted.is_empty() {
        return Err(unsupported);
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| unsupported)?;
    let key = start_key(password);
    let mut parts = BTreeMap::new();
    let mut locked: BTreeMap<String, (EntryCrypto, usize)> = BTreeMap::new();
    let mut order = Vec::new();
    let mut remaining = MAX_TOTAL_PLAIN;
    for index in 0..archive.len() {
        let (name, is_dir) = {
            let entry = archive.by_index_raw(index).map_err(|_| unsupported)?;
            (entry.name().to_string(), entry.is_dir())
        };
        if is_dir || !is_document_part(&name) {
            continue;
        }
        let plain = Zeroizing::new(read_part(&mut archive, index, remaining).ok_or(unsupported)?);
        remaining -= plain.len() as u64;
        let (ciphertext, meta) = lock_part(&plain, &key);
        locked.insert(name.clone(), (meta, plain.len()));
        order.push(name.clone());
        parts.insert(name, PartOut::Stored(ciphertext));
    }
    if locked.is_empty() {
        return Err(unsupported);
    }
    let missing: Vec<String> = order
        .iter()
        .filter(|path| !info.entries.contains(path))
        .cloned()
        .collect();
    let manifest = add_encryption_data(&xml, &locked, &missing).ok_or(unsupported)?;
    rewrite_package(bytes, parts, manifest)
}

fn write_event(writer: &mut Writer<Vec<u8>>, event: Event<'_>) -> Option<()> {
    writer.write_event(event).ok()
}

/// The manifest with every `encryption-data` element (and its children) removed.
fn strip_encryption_data(xml: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Vec::new());
    let mut skipping = 0usize;
    loop {
        let event = reader.read_event().ok()?;
        match &event {
            Event::Eof => break,
            Event::Start(start)
                if skipping > 0 || local_name(start.name().as_ref()) == b"encryption-data" =>
            {
                skipping += 1;
                continue;
            }
            Event::End(_) if skipping > 0 => {
                skipping -= 1;
                continue;
            }
            Event::Empty(start)
                if skipping > 0 || local_name(start.name().as_ref()) == b"encryption-data" =>
            {
                continue;
            }
            _ if skipping > 0 => continue,
            _ => {}
        }
        write_event(&mut writer, event)?;
    }
    String::from_utf8(writer.into_inner()).ok()
}

fn prefixed(prefix: &str, name: &str) -> String {
    if prefix.is_empty() {
        name.to_string()
    } else {
        format!("{prefix}:{name}")
    }
}

fn write_encryption_data(
    writer: &mut Writer<Vec<u8>>,
    prefix: &str,
    meta: &EntryCrypto,
) -> Option<()> {
    let checksum_type = format!("{MANIFEST_NS}#sha256-1k");
    let checksum = B64.encode(meta.digest);
    let iv = B64.encode(meta.iv);
    let salt = B64.encode(&meta.salt);
    let iterations = meta.iterations.to_string();
    let pbkdf2_name = format!("{MANIFEST_NS}#pbkdf2");

    let name = prefixed(prefix, "encryption-data");
    let mut start = BytesStart::new(name.as_str());
    start.push_attribute(("checksum-type", checksum_type.as_str()));
    start.push_attribute(("checksum", checksum.as_str()));
    write_event(writer, Event::Start(start))?;

    let algorithm = prefixed(prefix, "algorithm");
    let mut element = BytesStart::new(algorithm.as_str());
    element.push_attribute(("algorithm-name", AES256_CBC));
    element.push_attribute(("initialisation-vector", iv.as_str()));
    write_event(writer, Event::Empty(element))?;

    let derivation = prefixed(prefix, "key-derivation");
    let mut element = BytesStart::new(derivation.as_str());
    element.push_attribute(("key-derivation-name", pbkdf2_name.as_str()));
    element.push_attribute(("key-size", "32"));
    element.push_attribute(("iteration-count", iterations.as_str()));
    element.push_attribute(("salt", salt.as_str()));
    write_event(writer, Event::Empty(element))?;

    let generation = prefixed(prefix, "start-key-generation");
    let mut element = BytesStart::new(generation.as_str());
    element.push_attribute(("start-key-generation-name", SHA256_URI));
    element.push_attribute(("key-size", "32"));
    write_event(writer, Event::Empty(element))?;

    write_event(writer, Event::End(BytesEnd::new(name.as_str())))
}

fn has_attr(start: &BytesStart<'_>, name: &str) -> bool {
    start
        .attributes()
        .flatten()
        .any(|attr| local_name(attr.key.as_ref()) == name.as_bytes())
}

/// The manifest with `encryption-data` for every locked part, adding entries for parts the
/// manifest did not list, as the desktop editor does.
fn add_encryption_data(
    xml: &str,
    locked: &BTreeMap<String, (EntryCrypto, usize)>,
    missing: &[String],
) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new(Vec::new());
    let mut prefix = String::new();
    let mut depth = 0usize;
    let mut open_entry: Option<String> = None;
    let mut done: BTreeSet<String> = BTreeSet::new();
    loop {
        let event = reader.read_event().ok()?;
        match event {
            Event::Eof => break,
            Event::Start(start) => {
                let raw = start.name().as_ref().to_vec();
                let local = local_name(&raw).to_vec();
                if depth == 0 {
                    let name = String::from_utf8(raw.clone()).ok()?;
                    prefix = name
                        .rsplit_once(':')
                        .map(|(p, _)| p.to_string())
                        .unwrap_or_default();
                }
                depth += 1;
                if depth == 2 && local == b"file-entry" {
                    let path = attr_of(&start, "full-path")?;
                    let start = with_size(start, &path, locked);
                    write_event(&mut writer, Event::Start(start))?;
                    open_entry = Some(path);
                } else {
                    write_event(&mut writer, Event::Start(start))?;
                }
            }
            Event::Empty(start) if depth == 0 => {
                // `<manifest/>` with no entries: open it so the new entries go inside
                let name = String::from_utf8(start.name().as_ref().to_vec()).ok()?;
                prefix = name
                    .rsplit_once(':')
                    .map(|(p, _)| p.to_string())
                    .unwrap_or_default();
                write_event(&mut writer, Event::Start(start))?;
                write_missing_entries(&mut writer, &prefix, locked, missing, &mut done)?;
                write_event(&mut writer, Event::End(BytesEnd::new(name)))?;
            }
            Event::Empty(start) => {
                let local = local_name(start.name().as_ref()).to_vec();
                if depth == 1 && local == b"file-entry" {
                    let path = attr_of(&start, "full-path")?;
                    if let Some((meta, _)) = locked.get(&path) {
                        let name = String::from_utf8(start.name().as_ref().to_vec()).ok()?;
                        let start = with_size(start, &path, locked);
                        write_event(&mut writer, Event::Start(start))?;
                        write_encryption_data(&mut writer, &prefix, meta)?;
                        write_event(&mut writer, Event::End(BytesEnd::new(name)))?;
                        done.insert(path);
                    } else {
                        write_event(&mut writer, Event::Empty(start))?;
                    }
                } else {
                    write_event(&mut writer, Event::Empty(start))?;
                }
            }
            Event::End(end) => {
                if depth == 2
                    && let Some(path) = open_entry.take()
                    && let Some((meta, _)) = locked.get(&path)
                {
                    write_encryption_data(&mut writer, &prefix, meta)?;
                    done.insert(path);
                }
                if depth == 1 {
                    write_missing_entries(&mut writer, &prefix, locked, missing, &mut done)?;
                }
                depth = depth.saturating_sub(1);
                write_event(&mut writer, Event::End(end))?;
            }
            other => write_event(&mut writer, other)?,
        }
    }
    if locked.keys().any(|path| !done.contains(path)) {
        return None;
    }
    String::from_utf8(writer.into_inner()).ok()
}

/// Entries for locked parts the manifest did not list.
fn write_missing_entries(
    writer: &mut Writer<Vec<u8>>,
    prefix: &str,
    locked: &BTreeMap<String, (EntryCrypto, usize)>,
    missing: &[String],
    done: &mut BTreeSet<String>,
) -> Option<()> {
    for path in missing {
        let (meta, size) = locked.get(path)?;
        let name = prefixed(prefix, "file-entry");
        let media = if path.ends_with(".xml") {
            "application/xml"
        } else {
            "application/octet-stream"
        };
        let size = size.to_string();
        let mut start = BytesStart::new(name.as_str());
        start.push_attribute(("full-path", path.as_str()));
        start.push_attribute(("media-type", media));
        start.push_attribute(("size", size.as_str()));
        write_event(writer, Event::Start(start))?;
        write_encryption_data(writer, prefix, meta)?;
        write_event(writer, Event::End(BytesEnd::new(name.as_str())))?;
        done.insert(path.clone());
    }
    Some(())
}

fn with_size<'a>(
    start: BytesStart<'a>,
    path: &str,
    locked: &BTreeMap<String, (EntryCrypto, usize)>,
) -> BytesStart<'a> {
    match locked.get(path) {
        Some((_, size)) if !has_attr(&start, "size") => {
            let mut start = start;
            start.push_attribute(("size", size.to_string().as_str()));
            start
        }
        _ => start,
    }
}

// ---------------------------------------------------------------------------------------------
// HWP 5: EncryptVersion 4 (AES-128 with 1-bit cipher feedback over each document stream)
// and legacy EncryptVersion 0 (DES-ECB, read-only).

const HEADER_PATH: &str = "/FileHeader";
const HEADER_FLAGS: usize = 36;
const HEADER_ENCRYPT_VERSION: usize = 44;
const FLAG_COMPRESSED: u32 = 0x01;
const FLAG_ENCRYPTED: u32 = 0x02;
const UNSUPPORTED_FLAGS: u32 = 0x04 | 0x10;
const ENCRYPT_VERSION: u32 = 4;
const LEGACY_DES_ENCRYPT_VERSION: u32 = 0;
const LEGACY_DES_FOOTER: [u8; 4] = [0x38, 0xa4, 0xce, 0x59];
const DOC_INFO_LIMIT: u64 = 64 * 1024 * 1024;
const BIN_DATA_LIMIT: u64 = 512 * 1024 * 1024;
const TAG_DOCUMENT_PROPERTIES: u16 = 16;
const TAG_BIN_DATA: u16 = 18;

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

fn kind_of_header(header: &[u8]) -> HwpPasswordKind {
    if header.len() < 48 || !header.starts_with(b"HWP Document File") {
        return HwpPasswordKind::Unsupported;
    }
    let flags = u32_at(header, HEADER_FLAGS).unwrap_or(0);
    if flags & UNSUPPORTED_FLAGS != 0 {
        return HwpPasswordKind::Unsupported;
    }
    if flags & FLAG_ENCRYPTED == 0 {
        return HwpPasswordKind::Plain;
    }
    match u32_at(header, HEADER_ENCRYPT_VERSION) {
        Some(ENCRYPT_VERSION) | Some(LEGACY_DES_ENCRYPT_VERSION) => HwpPasswordKind::Protected,
        _ => HwpPasswordKind::Unsupported,
    }
}

fn hwp5_kind(bytes: &[u8]) -> HwpPasswordKind {
    match hwp5_wasm::read_stream_inner(bytes, HEADER_PATH, false) {
        Some(header) => kind_of_header(&header),
        None => HwpPasswordKind::Unsupported,
    }
}

/// HWP5 EncryptVersion 4 key derivation, as in rhwp-password-crypto at 981ce66b.
fn hwp5_key(password: &str) -> Zeroizing<[u8; 16]> {
    let bytes = password.as_bytes();
    let mut input = Zeroizing::new(Vec::with_capacity(bytes.len() * 2));
    for (i, byte) in bytes.iter().enumerate() {
        let previous = if i == 0 { 0xec } else { bytes[i - 1] };
        input.push(previous.rotate_left(1));
        input.push(*byte);
    }
    let mut digest = Sha1::digest(&*input);
    let mut key = Zeroizing::new([0u8; 16]);
    key.copy_from_slice(&digest[..16]);
    digest.as_mut_slice().zeroize();
    key
}

/// HWP5 EncryptVersion 0 (legacy DES) key derivation, as in rhwp-password-crypto.
fn hwp5_legacy_des_key(password: &str) -> Zeroizing<[u8; 8]> {
    let mut rolling = Zeroizing::new([0u8; 7]);
    for (index, byte) in password
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .enumerate()
    {
        let slot = index % rolling.len();
        rolling[slot] = (rolling[slot] ^ byte).rotate_left(1);
    }
    let mut key = Zeroizing::new([0u8; 8]);
    for bit_index in 0..56 {
        let source = rolling[bit_index / 8];
        let source_bit = (source >> (7 - (bit_index % 8))) & 1;
        key[bit_index / 7] |= source_bit << (7 - (bit_index % 7));
    }
    key
}

/// DES-ECB over whole 8-byte blocks (legacy HWP5 EncryptVersion 0).
fn legacy_des_decrypt(input: &[u8], key: &[u8; 8]) -> Option<Vec<u8>> {
    use des::cipher::{BlockDecrypt, KeyInit as _};
    let cipher = des::Des::new_from_slice(key).ok()?;
    let mut output = input.to_vec();
    for block in output.chunks_exact_mut(8) {
        let block: &mut [u8; 8] = block.try_into().ok()?;
        let block: &mut des::cipher::Block<des::Des> = block.into();
        cipher.decrypt_block(block);
    }
    Some(output)
}

/// Removes the optional footer (`38 a4 ce 59` + CRC32) and decrypts a legacy DES stream.
/// The trailing compact trailer and zero alignment padding stay and are ignored by deflate.
fn decrypt_legacy_des_stream(input: &[u8], key: &[u8; 8]) -> Option<Vec<u8>> {
    let payload_len = if input.len() >= 8
        && input.len() - 8 > 0
        && (input.len() - 8).is_multiple_of(8)
        && input[input.len() - 8..input.len() - 4] == LEGACY_DES_FOOTER
    {
        input.len() - 8
    } else {
        input.len()
    };
    if payload_len == 0 || !payload_len.is_multiple_of(8) {
        return None;
    }
    legacy_des_decrypt(&input[..payload_len], key)
}

/// AES-128 with 1-bit cipher feedback and a zero IV.
fn cfb1(input: &[u8], cipher: &Aes128, encrypt: bool) -> Vec<u8> {
    let mut register: u128 = 0;
    let mut output = Vec::with_capacity(input.len());
    let mut block = aes::Block::default();
    for byte in input {
        let mut value = 0u8;
        for bit in (0..8).rev() {
            block.copy_from_slice(&register.to_be_bytes());
            cipher.encrypt_block(&mut block);
            let incoming = (byte >> bit) & 1;
            let transformed = incoming ^ (block[0] >> 7);
            value |= transformed << bit;
            register = (register << 1) | u128::from(if encrypt { transformed } else { incoming });
        }
        output.push(value);
    }
    register.zeroize();
    block.as_mut_slice().zeroize();
    output
}

fn is_password_stream(path: &str) -> bool {
    let path = path.trim_start_matches('/');
    let lower = path.to_ascii_lowercase();
    let section = |prefix: &str| {
        lower
            .strip_prefix(prefix)
            .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
    };
    lower == "docinfo"
        || section("bodytext/section")
        || section("viewtext/section")
        || lower.starts_with("bindata/")
        || lower.starts_with("scripts/")
}

/// The BinData id in a stream path like `BinData/BIN0001.png`.
fn bin_data_id(path: &str) -> Option<u16> {
    let name = path.trim_start_matches('/');
    let rest = name.get(..8)?;
    if !rest.eq_ignore_ascii_case("bindata/") {
        return None;
    }
    let file = &name[8..];
    if file.len() < 8 || !file[..3].eq_ignore_ascii_case("bin") || file.as_bytes()[7] != b'.' {
        return None;
    }
    u16::from_str_radix(&file[3..7], 16).ok()
}

fn bin_data_compression(
    info: &[u8],
    compressed: bool,
) -> Result<BTreeMap<u16, bool>, HwpPasswordError> {
    let wrong = HwpPasswordError::WrongPassword;
    let records = if compressed {
        inflate_bounded(info, DOC_INFO_LIMIT).ok_or(wrong)?
    } else {
        info.to_vec()
    };
    let parsed = hwp5_wasm::parse_records_inner(&records).ok_or(wrong)?;
    if parsed.first().map(|r| r.tag) != Some(TAG_DOCUMENT_PROPERTIES) {
        return Err(wrong);
    }
    let mut map = BTreeMap::new();
    for record in parsed {
        if record.tag != TAG_BIN_DATA || record.end - record.body < 4 {
            continue;
        }
        let attr = u16_at(&records, record.body).ok_or(wrong)?;
        if attr & 0xf == 0 {
            continue;
        }
        let kind = (attr >> 4) & 3;
        let id = u16_at(&records, record.body + 2).ok_or(wrong)?;
        map.insert(id, kind == 1 || (kind != 2 && compressed));
    }
    Ok(map)
}

struct Storage {
    path: String,
    clsid: uuid::Uuid,
    state_bits: u32,
}

struct Stream {
    path: String,
    data: Vec<u8>,
    state_bits: u32,
}

fn normalized(entry: &cfb::Entry) -> Option<String> {
    let raw = entry.path().to_str()?.replace('\\', "/");
    let trimmed = raw.trim_end_matches('/');
    Some(if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    })
}

/// The empty stream the desktop's container writer (SheetJS) leaves behind; not part of the
/// document, so it is not carried over (as `hwp5-wasm` does not).
fn is_library_marker(path: &str) -> bool {
    path.split('/').any(|segment| {
        segment.trim_start_matches(|c: char| c.is_control() || c == ' ') == "Sh33tJ5"
    })
}

fn hwp5_transform(
    bytes: &[u8],
    password: &str,
    encrypt: bool,
) -> Result<Vec<u8>, HwpPasswordError> {
    let unsupported = HwpPasswordError::Unsupported;
    let mut comp = cfb::CompoundFile::open(Cursor::new(bytes)).map_err(|_| unsupported)?;
    let version = comp.version();
    let root_clsid = *comp.root_entry().clsid();
    let root_state_bits = comp.root_entry().state_bits();
    let mut storages = Vec::new();
    let mut meta = Vec::new();
    for entry in comp.walk() {
        if entry.is_root() {
            continue;
        }
        let path = normalized(&entry).ok_or(unsupported)?;
        if is_library_marker(&path) {
            continue;
        }
        if entry.is_storage() {
            storages.push(Storage {
                path,
                clsid: *entry.clsid(),
                state_bits: entry.state_bits(),
            });
        } else if entry.is_stream() {
            meta.push((path, entry.state_bits()));
        }
    }
    let mut streams = Vec::with_capacity(meta.len());
    for (path, state_bits) in meta {
        let mut data = Vec::new();
        comp.open_stream(&path)
            .and_then(|mut s| s.read_to_end(&mut data))
            .map_err(|_| unsupported)?;
        streams.push(Stream {
            path,
            data,
            state_bits,
        });
    }

    let header_index = streams
        .iter()
        .position(|s| s.path.eq_ignore_ascii_case(HEADER_PATH))
        .ok_or(unsupported)?;
    let wanted = if encrypt {
        HwpPasswordKind::Plain
    } else {
        HwpPasswordKind::Protected
    };
    if kind_of_header(&streams[header_index].data) != wanted {
        return Err(unsupported);
    }
    let flags = u32_at(&streams[header_index].data, HEADER_FLAGS).ok_or(unsupported)?;
    let compressed = flags & FLAG_COMPRESSED != 0;
    let header_version = u32_at(&streams[header_index].data, HEADER_ENCRYPT_VERSION);
    let legacy = !encrypt && header_version == Some(LEGACY_DES_ENCRYPT_VERSION);

    let key = if legacy {
        None
    } else {
        Some(hwp5_key(password))
    };
    let cipher = match key.as_deref() {
        Some(key) => Some(Aes128::new_from_slice(key).map_err(|_| unsupported)?),
        None => None,
    };
    let legacy_key = legacy.then(|| hwp5_legacy_des_key(password));
    let transform = |input: &[u8]| -> Result<Vec<u8>, HwpPasswordError> {
        if let Some(key) = &legacy_key {
            return decrypt_legacy_des_stream(input, key).ok_or(HwpPasswordError::WrongPassword);
        }
        Ok(cfb1(input, cipher.as_ref().unwrap(), encrypt))
    };

    let doc_info = streams
        .iter()
        .find(|s| s.path.eq_ignore_ascii_case("/DocInfo"))
        .ok_or(unsupported)?;
    let plain_info = if encrypt {
        Zeroizing::new(doc_info.data.clone())
    } else {
        Zeroizing::new(transform(&doc_info.data)?)
    };
    let bin_compression = bin_data_compression(&plain_info, compressed)?;

    for stream in streams.iter_mut() {
        if !is_password_stream(&stream.path) {
            continue;
        }
        let plain_compression = bin_data_id(&stream.path)
            .and_then(|id| bin_compression.get(&id).copied())
            .unwrap_or(compressed);
        let mut data = if encrypt {
            std::mem::take(&mut stream.data)
        } else {
            transform(&stream.data)?
        };
        if !legacy && plain_compression != compressed {
            // With EncryptVersion 4 Hancom uses the global compression flag for BinData.
            // Legacy DES follows the BinData compression attribute, so its plain form matches.
            let deflated = if encrypt {
                compressed
            } else {
                plain_compression
            };
            data = if deflated {
                deflate(&data)
            } else {
                inflate_bounded(&data, BIN_DATA_LIMIT).ok_or(HwpPasswordError::WrongPassword)?
            };
        }
        stream.data = if encrypt { transform(&data)? } else { data };
    }

    let header = &mut streams[header_index].data;
    let next_flags = if encrypt {
        flags | FLAG_ENCRYPTED
    } else {
        flags & !FLAG_ENCRYPTED
    };
    header[HEADER_FLAGS..HEADER_FLAGS + 4].copy_from_slice(&next_flags.to_le_bytes());
    if encrypt {
        header[HEADER_ENCRYPT_VERSION..HEADER_ENCRYPT_VERSION + 4]
            .copy_from_slice(&ENCRYPT_VERSION.to_le_bytes());
    }

    let out = write_container(version, root_clsid, root_state_bits, &storages, &streams)
        .ok_or(unsupported)?;
    let expected = if encrypt {
        HwpPasswordKind::Protected
    } else {
        HwpPasswordKind::Plain
    };
    if hwp5_kind(&out) != expected {
        return Err(unsupported);
    }
    Ok(out)
}

fn write_container(
    version: cfb::Version,
    root_clsid: uuid::Uuid,
    root_state_bits: u32,
    storages: &[Storage],
    streams: &[Stream],
) -> Option<Vec<u8>> {
    let mut out = cfb::CompoundFile::create_with_version(version, Cursor::new(Vec::new())).ok()?;
    if !root_clsid.is_nil() {
        out.set_storage_clsid("/", root_clsid).ok()?;
    }
    if root_state_bits != 0 {
        out.set_state_bits("/", root_state_bits).ok()?;
    }
    for storage in storages {
        out.create_storage_all(&storage.path).ok()?;
        if !storage.clsid.is_nil() {
            out.set_storage_clsid(&storage.path, storage.clsid).ok()?;
        }
        if storage.state_bits != 0 {
            out.set_state_bits(&storage.path, storage.state_bits).ok()?;
        }
    }
    for stream in streams {
        if let Some(idx) = stream.path.rfind('/')
            && idx > 0
            && !out.is_storage(&stream.path[..idx])
        {
            out.create_storage_all(&stream.path[..idx]).ok()?;
        }
        {
            let mut writer = out.create_stream(&stream.path).ok()?;
            writer.write_all(&stream.data).ok()?;
        }
        if stream.state_bits != 0 {
            out.set_state_bits(&stream.path, stream.state_bits).ok()?;
        }
    }
    out.flush().ok()?;
    Some(out.into_inner().into_inner())
}

#[cfg(test)]
#[path = "password_tests.rs"]
mod tests;
