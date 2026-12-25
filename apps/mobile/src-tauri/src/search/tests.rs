use crate::search::extract_hwp::{decode_hwp5_para_text, extract_hwp5_bytes, extract_hwp_or_hwpx};
use crate::search::extract_ooxml::{
    extract_docx_file, extract_epub_file, extract_pptx_file, extract_xlsx_file, extract_xmind_file,
};
use crate::search::extract_text::{extract_csv_file, extract_html_file, extract_text_file};
use crate::search::extract_xls::extract_xls_file;
use crate::search::index::{IndexLookup, SearchIndex};
use crate::search::matcher::{CompiledQuery, match_blocks, split_sentences};
use crate::search::service::DocSearchService;
use crate::search::types::{
    BlockLocator, DocSearchEvent, DocumentJumpTarget, ExtractOutcome, ExtractedBlock, KeywordPreset,
    PdfExtractStatus, SearchOptions, SearchPhase, SearchQueryMode,
    SearchScope, SkipReason, StartSearchRequest, SubmitPdfPagesPayload,
};
use crate::storage::{MobileDocFormat, MobileFileService};
use flate2::Compression;
use flate2::write::DeflateEncoder;
use std::io::{Cursor, Write};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri_plugin_ieum_mobile::fs::{
    HostFileBridge, NativePdfPageText, NativePdfTextResult,
};

fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut w = zip::ZipWriter::new(Cursor::new(&mut out));
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            w.start_file(*name, opts).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
    }
    out
}

fn make_hwp_record(tag: u16, level: u16, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let word = (u32::from(tag) & 0x3ff)
        | ((u32::from(level) & 0x3ff) << 10)
        | ((payload.len() as u32) << 20);
    out.extend_from_slice(&word.to_le_bytes());
    out.extend_from_slice(payload);
    out
}

fn encode_utf16le(s: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for u in s.encode_utf16() {
        out.extend_from_slice(&u.to_le_bytes());
    }
    out
}

fn build_hwp5_fixture(flags: u32, para_texts: &[Vec<u8>]) -> Vec<u8> {
    let compressed = (flags & hwp5_wasm::FLAG_COMPRESSED) != 0;
    let mut header = vec![0u8; 256];
    header[..hwp5_wasm::SIGNATURE.len()].copy_from_slice(hwp5_wasm::SIGNATURE);
    header[32..36].copy_from_slice(&0x0501_0000u32.to_le_bytes());
    header[36..40].copy_from_slice(&flags.to_le_bytes());

    let mut section = Vec::new();
    for text_body in para_texts {
        section.extend_from_slice(&make_hwp_record(66, 0, &[0u8; 22]));
        section.extend_from_slice(&make_hwp_record(67, 1, text_body));
    }
    let section_raw = if compressed {
        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&section).unwrap();
        enc.finish().unwrap()
    } else {
        section
    };

    let mut comp = cfb::CompoundFile::create(Cursor::new(Vec::new())).unwrap();
    comp.create_stream("/FileHeader")
        .unwrap()
        .write_all(&header)
        .unwrap();
    comp.create_storage("/BodyText").unwrap();
    comp.create_stream("/BodyText/Section0")
        .unwrap()
        .write_all(&section_raw)
        .unwrap();
    // Add a fake large /BinData stream to prove extraction ignores images.
    comp.create_storage("/BinData").unwrap();
    comp.create_stream("/BinData/BIN0001.jpg")
        .unwrap()
        .write_all(&vec![0xFFu8; 4096])
        .unwrap();
    comp.flush().unwrap();
    comp.into_inner().into_inner()
}

fn biff_rec(id: u16, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(4 + payload.len());
    out.extend_from_slice(&id.to_le_bytes());
    out.extend_from_slice(&(payload.len() as u16).to_le_bytes());
    out.extend_from_slice(payload);
    out
}

fn build_xls_fixture(encrypted: bool) -> Vec<u8> {
    let mut wb = Vec::new();
    wb.extend_from_slice(&biff_rec(0x0809, &[0x00, 0x06, 0x05, 0x00, 0, 0, 0, 0])); // BOF globals
    if encrypted {
        wb.extend_from_slice(&biff_rec(0x002F, &[0x01, 0x00])); // FILEPASS
    }
    wb.extend_from_slice(&biff_rec(0x0042, &949u16.to_le_bytes())); // CODEPAGE CP949

    // Placeholder BOUNDSHEET; patch offset once known.
    let boundsheet_off = wb.len();
    let sheet_name_utf16 = encode_utf16le("예산표");
    let mut bs = vec![0u8; 6];
    bs.push(3); // cch
    bs.push(1); // utf16
    bs.extend_from_slice(&sheet_name_utf16);
    wb.extend_from_slice(&biff_rec(0x0085, &bs));

    // SST with 1 Korean UTF-16LE string: "임대차 보증금 정산 완료."
    let s0 = "임대차 보증금 정산 완료.";
    let s0_u16 = encode_utf16le(s0);
    let mut sst = Vec::new();
    sst.extend_from_slice(&1u32.to_le_bytes()); // total
    sst.extend_from_slice(&1u32.to_le_bytes()); // unique
    sst.extend_from_slice(&(s0.encode_utf16().count() as u16).to_le_bytes());
    sst.push(1); // UTF-16LE
    sst.extend_from_slice(&s0_u16);
    wb.extend_from_slice(&biff_rec(0x00FC, &sst));
    wb.extend_from_slice(&biff_rec(0x000A, &[])); // EOF globals

    let sheet_bof_pos = wb.len() as u32;
    wb[boundsheet_off + 4..boundsheet_off + 8].copy_from_slice(&sheet_bof_pos.to_le_bytes());

    wb.extend_from_slice(&biff_rec(0x0809, &[0x00, 0x06, 0x10, 0x00, 0, 0, 0, 0])); // BOF sheet
    // LABELSST at row 2, col 1 (B3) -> sst[0]
    let mut labelsst = Vec::new();
    labelsst.extend_from_slice(&2u16.to_le_bytes());
    labelsst.extend_from_slice(&1u16.to_le_bytes());
    labelsst.extend_from_slice(&0u16.to_le_bytes()); // xf
    labelsst.extend_from_slice(&0u32.to_le_bytes()); // sst idx
    wb.extend_from_slice(&biff_rec(0x00FD, &labelsst));
    wb.extend_from_slice(&biff_rec(0x000A, &[])); // EOF sheet

    let mut comp = cfb::CompoundFile::create(Cursor::new(Vec::new())).unwrap();
    comp.create_stream("/Workbook")
        .unwrap()
        .write_all(&wb)
        .unwrap();
    comp.flush().unwrap();
    comp.into_inner().into_inner()
}

#[test]
fn sentence_splitter_respects_decimals_dates_clauses_and_abbreviations() {
    let text = "제1조. 2026.12.06 기준 위약금은 3.14%이며 Dr. Kim이 검토했다. 참고: https://example.com/a.pdf 확인 바랍니다! 정말 끝인가요?";
    let parts: Vec<&str> = split_sentences(text).into_iter().map(|s| s.text).collect();
    assert_eq!(
        parts,
        vec![
            "제1조. 2026.12.06 기준 위약금은 3.14%이며 Dr. Kim이 검토했다.",
            "참고: https://example.com/a.pdf 확인 바랍니다!",
            "정말 끝인가요?",
        ]
    );
}

#[test]
fn matcher_handles_korean_particles_and_or_exclude_nfd_and_whitespace() {
    let blocks = vec![
        ExtractedBlock {
            text: "본 임대차 계약서를 2026년 12월까지 제출합니다. 매 매 대 금 지급 조건은 별첨을 따릅니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 0 },
        },
        ExtractedBlock {
            text: "임대차 계약서 초안(폐기 예정)입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 1 },
        },
        ExtractedBlock {
            // macOS NFD decomposed Hangul for "한글"
            text: "\u{1112}\u{1161}\u{11AB}\u{1100}\u{1173}\u{11AF} 문서 검색 시험입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 2 },
        },
    ];

    // OR + exclude
    let opts = SearchOptions {
        mode: SearchQueryMode::Or,
        exclude_terms: vec!["폐기".to_string()],
        ..Default::default()
    };
    let q = CompiledQuery::compile(&["계약서".to_string(), "한글".to_string()], &opts).unwrap();
    let hits = match_blocks("d1", &blocks, &q);
    assert_eq!(hits.len(), 2);
    assert!(hits[0].sentence.contains("계약서를"));
    assert_eq!(hits[0].highlights[0].term_index, 0);
    // NFD Hangul highlight must span all 6 UTF-16 jamo code units cleanly.
    assert_eq!(hits[1].highlights[0].start, 0);
    assert_eq!(hits[1].highlights[0].end, 6);

    // Space-insensitive matching with exact UTF-16 back-mapping
    let ws_opts = SearchOptions {
        ignore_whitespace: true,
        ..Default::default()
    };
    let q_ws = CompiledQuery::compile(&["매매대금".to_string()], &ws_opts).unwrap();
    let ws_hits = match_blocks("d1", &blocks, &q_ws);
    assert_eq!(ws_hits.len(), 1);
    let hl = &ws_hits[0].highlights[0];
    let slice: Vec<u16> = ws_hits[0].sentence.encode_utf16().collect();
    let highlighted = String::from_utf16(&slice[hl.start..hl.end]).unwrap();
    assert_eq!(highlighted, "매 매 대 금");

    // AND mode requires both terms in the same sentence
    let and_opts = SearchOptions {
        mode: SearchQueryMode::And,
        ..Default::default()
    };
    let q_and = CompiledQuery::compile(&["임대차".to_string(), "2026".to_string()], &and_opts).unwrap();
    let and_hits = match_blocks("d1", &blocks, &q_and);
    assert_eq!(and_hits.len(), 1);
    assert!(and_hits[0].sentence.contains("제출합니다."));
}

#[test]
fn hwp5_and_hwpx_pure_rust_extractors_handle_controls_and_protection() {
    let cancelled = AtomicBool::new(false);

    // Inline tab (code 9 = 8 code units) + extended control (code 11 = 8 code units) + Korean text.
    let mut para0 = encode_utf16le("제1항");
    para0.extend_from_slice(&9u16.to_le_bytes());
    para0.extend_from_slice(&[0u8; 14]); // 7 remaining u16s of tab control
    para0.extend_from_slice(&encode_utf16le("위약금 조항입니다."));
    let mut para1 = Vec::new();
    para1.extend_from_slice(&11u16.to_le_bytes());
    para1.extend_from_slice(&[0u8; 14]); // 7 remaining u16s of drawing/table anchor
    para1.extend_from_slice(&encode_utf16le("두 번째 문단입니다."));

    assert_eq!(decode_hwp5_para_text(&para0), "제1항\t위약금 조항입니다.");
    assert_eq!(decode_hwp5_para_text(&para1), "두 번째 문단입니다.");

    let hwp_bytes = build_hwp5_fixture(hwp5_wasm::FLAG_COMPRESSED, &[para0.clone(), para1.clone()]);
    let ExtractOutcome::Ok(blocks) = extract_hwp5_bytes(&hwp_bytes, &cancelled).unwrap() else {
        panic!("expected ok hwp5 blocks");
    };
    assert_eq!(blocks.len(), 2);
    assert!(matches!(blocks[0].locator, BlockLocator::Hwp { section: 0, para: 0, .. }));
    assert!(matches!(blocks[1].locator, BlockLocator::Hwp { section: 0, para: 1, .. }));

    // Encrypted HWP 5 must be skipped.
    let enc_bytes = build_hwp5_fixture(
        hwp5_wasm::FLAG_COMPRESSED | hwp5_wasm::FLAG_ENCRYPTED,
        &[para0.clone()],
    );
    assert!(matches!(
        extract_hwp5_bytes(&enc_bytes, &cancelled).unwrap(),
        ExtractOutcome::Skipped(SkipReason::Encrypted)
    ));

    // Distribution HWP 5 must be skipped.
    let dist_bytes = build_hwp5_fixture(
        hwp5_wasm::FLAG_COMPRESSED | hwp5_wasm::FLAG_DISTRIBUTION,
        &[para0],
    );
    assert!(matches!(
        extract_hwp5_bytes(&dist_bytes, &cancelled).unwrap(),
        ExtractOutcome::Skipped(SkipReason::Distribution)
    ));

    // HWPX extraction
    let dir = tempfile::tempdir().unwrap();
    let hwpx_path = dir.path().join("sample.hwpx");
    let hwpx = build_zip(&[
        ("META-INF/manifest.xml", b"<manifest/>"),
        (
            "Contents/section0.xml",
            r#"<hs:sec><hp:p><hp:run><hp:t>임대차 계약 해지 통보.</hp:t></hp:run></hp:p><hp:p><hp:run><hp:t>보증금 반환 기한.</hp:t></hp:run></hp:p></hs:sec>"#.as_bytes(),
        ),
    ]);
    std::fs::write(&hwpx_path, hwpx).unwrap();
    let ExtractOutcome::Ok(hwpx_blocks) = extract_hwp_or_hwpx(&hwpx_path, true, &cancelled).unwrap()
    else {
        panic!("expected ok hwpx");
    };
    assert_eq!(hwpx_blocks.len(), 2);
    assert_eq!(hwpx_blocks[0].text, "임대차 계약 해지 통보.");
    assert!(matches!(hwpx_blocks[1].locator, BlockLocator::Hwp { section: 0, para: 1, .. }));
}

#[test]
fn ooxml_xls_epub_xmind_csv_html_and_cp949_text_extractors_work() {
    let dir = tempfile::tempdir().unwrap();
    let cancelled = AtomicBool::new(false);

    // DOCX
    let docx_path = dir.path().join("a.docx");
    let docx = build_zip(&[(
        "word/document.xml",
        r#"<w:document><w:body><w:p><w:r><w:t>워드 계약서 본문입니다.</w:t></w:r><w:del><w:r><w:delText>삭제된글</w:delText></w:r></w:del></w:p></w:body></w:document>"#.as_bytes(),
    )]);
    std::fs::write(&docx_path, docx).unwrap();
    let ExtractOutcome::Ok(docx_blocks) = extract_docx_file(&docx_path, &cancelled).unwrap() else {
        panic!("docx ok");
    };
    assert_eq!(docx_blocks.len(), 1);
    assert_eq!(docx_blocks[0].text, "워드 계약서 본문입니다.");

    // XLSX
    let xlsx_path = dir.path().join("a.xlsx");
    let xlsx = build_zip(&[
        (
            "xl/workbook.xml",
            r#"<workbook><sheets><sheet name="견적서" sheetId="1" r:id="rId1"/></sheets></workbook>"#.as_bytes(),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            br#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/sharedStrings.xml",
            r#"<sst><si><t>공급가액 합계</t></si></sst>"#.as_bytes(),
        ),
        (
            "xl/worksheets/sheet1.xml",
            br#"<worksheet><sheetData><row r="3"><c r="B3" t="s"><v>0</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    std::fs::write(&xlsx_path, xlsx).unwrap();
    let ExtractOutcome::Ok(xlsx_blocks) = extract_xlsx_file(&xlsx_path, &cancelled).unwrap() else {
        panic!("xlsx ok");
    };
    assert_eq!(xlsx_blocks.len(), 1);
    assert_eq!(xlsx_blocks[0].text, "공급가액 합계");
    assert!(matches!(
        &xlsx_blocks[0].locator,
        BlockLocator::Sheet { sheet_index: 0, sheet_name, row: 2, col: 1 } if sheet_name == "견적서"
    ));

    // XLS (BIFF8 + encrypted)
    let xls_path = dir.path().join("a.xls");
    std::fs::write(&xls_path, build_xls_fixture(false)).unwrap();
    let ExtractOutcome::Ok(xls_blocks) = extract_xls_file(&xls_path, &cancelled).unwrap() else {
        panic!("xls ok");
    };
    assert_eq!(xls_blocks.len(), 1);
    assert_eq!(xls_blocks[0].text, "임대차 보증금 정산 완료.");

    let xls_enc_path = dir.path().join("enc.xls");
    std::fs::write(&xls_enc_path, build_xls_fixture(true)).unwrap();
    assert!(matches!(
        extract_xls_file(&xls_enc_path, &cancelled).unwrap(),
        ExtractOutcome::Skipped(SkipReason::Encrypted)
    ));

    // PPTX
    let pptx_path = dir.path().join("a.pptx");
    let pptx = build_zip(&[
        (
            "ppt/presentation.xml",
            br#"<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>"#,
        ),
        (
            "ppt/_rels/presentation.xml.rels",
            br#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>"#,
        ),
        (
            "ppt/slides/slide1.xml",
            r#"<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>분기별 매출 요약</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#.as_bytes(),
        ),
        (
            "ppt/slides/_rels/slide1.xml.rels",
            br#"<Relationships><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>"#,
        ),
        (
            "ppt/notesSlides/notesSlide1.xml",
            r#"<p:notes><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>발표자 메모 위약금 언급</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>"#.as_bytes(),
        ),
    ]);
    std::fs::write(&pptx_path, pptx).unwrap();
    let ExtractOutcome::Ok(pptx_blocks) = extract_pptx_file(&pptx_path, &cancelled).unwrap() else {
        panic!("pptx ok");
    };
    assert_eq!(pptx_blocks.len(), 2);
    assert!(matches!(pptx_blocks[0].locator, BlockLocator::Pptx { slide_index: 0, in_notes: false }));
    assert!(matches!(pptx_blocks[1].locator, BlockLocator::Pptx { slide_index: 0, in_notes: true }));

    // EPUB
    let epub_path = dir.path().join("a.epub");
    let epub = build_zip(&[
        (
            "META-INF/container.xml",
            br#"<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"#,
        ),
        (
            "OEBPS/content.opf",
            br#"<package><manifest><item id="c1" href="ch1.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>"#,
        ),
        (
            "OEBPS/ch1.xhtml",
            r#"<html><body><h1>제1장</h1><p>전자책 본문에서 위약금을 확인합니다.</p></body></html>"#.as_bytes(),
        ),
    ]);
    std::fs::write(&epub_path, epub).unwrap();
    let ExtractOutcome::Ok(epub_blocks) = extract_epub_file(&epub_path, &cancelled).unwrap() else {
        panic!("epub ok");
    };
    assert!(epub_blocks.iter().any(|b| b.text.contains("위약금")));

    // XMIND
    let xmind_path = dir.path().join("a.xmind");
    let xmind = build_zip(&[(
        "content.json",
        r#"[{"title":"전략 지도","rootTopic":{"id":"root1","title":"중심 주제","children":{"attached":[{"id":"t2","title":"위약금 리스크","notes":{"plain":{"content":"상세 검토 필요"}}}]}}}]"#.as_bytes(),
    )]);
    std::fs::write(&xmind_path, xmind).unwrap();
    let ExtractOutcome::Ok(xmind_blocks) = extract_xmind_file(&xmind_path, &cancelled).unwrap() else {
        panic!("xmind ok");
    };
    assert!(xmind_blocks.iter().any(|b| {
        b.text.contains("위약금")
            && matches!(&b.locator, BlockLocator::Xmind { sheet_index: 0, topic_id: Some(id) } if id == "t2")
    }));

    // CP949 TXT
    let cp949_path = dir.path().join("cp949.txt");
    let (encoded, _, _) = encoding_rs::EUC_KR.encode("대한민국 계약서 조항은 매우 중요합니다.\n두 번째 줄입니다.");
    std::fs::write(&cp949_path, encoded.as_ref()).unwrap();
    let ExtractOutcome::Ok(txt_blocks) = extract_text_file(&cp949_path, &cancelled).unwrap() else {
        panic!("cp949 ok");
    };
    assert_eq!(txt_blocks.len(), 2);
    assert!(txt_blocks[0].text.contains("계약서"));

    // CSV & HTML
    let csv_path = dir.path().join("a.csv");
    std::fs::write(&csv_path, "항목,비고\n\"위약금, 10%\",필수 확인\n").unwrap();
    let ExtractOutcome::Ok(csv_blocks) = extract_csv_file(&csv_path, &cancelled).unwrap() else {
        panic!("csv ok");
    };
    assert!(csv_blocks.iter().any(|b| {
        b.text == "위약금, 10%"
            && matches!(b.locator, BlockLocator::Sheet { row: 1, col: 0, .. })
    }));

    let html_path = dir.path().join("a.html");
    std::fs::write(
        &html_path,
        "<html><head><style>body{color:red}</style></head><body><p>HTML &amp; 본문 위약금 안내.</p><script>var 위약금=1;</script></body></html>",
    )
    .unwrap();
    let ExtractOutcome::Ok(html_blocks) = extract_html_file(&html_path, &cancelled).unwrap() else {
        panic!("html ok");
    };
    assert_eq!(html_blocks.len(), 1);
    assert_eq!(html_blocks[0].text, "HTML & 본문 위약금 안내.");
}

#[test]
fn search_index_enforces_backup_exclusion_ai_isolation_and_folder_purge() {
    let dir = tempfile::tempdir().unwrap();
    let bridge = HostFileBridge::new();
    let idx = SearchIndex::open(dir.path(), Some(&bridge));

    assert_eq!(bridge.backup_excluded_paths().len(), 1);
    assert!(bridge.backup_excluded_paths()[0].ends_with("search-index"));

    let blocks = vec![ExtractedBlock {
        text: "기밀 계약 문구입니다.".to_string(),
        locator: BlockLocator::Text {
            line_number: 1,
            char_offset: 0,
        },
    }];
    idx.put_blocks("doc_a", "folder:f1", Some(120), Some(1000), &blocks);
    idx.put_blocks("doc_b", "folder:f2", Some(240), Some(2000), &blocks);
    idx.flush();

    // Verify manifest explicitly marks `aiReadable: false`.
    let manifest_raw = std::fs::read_to_string(idx.dir().join("manifest.json")).unwrap();
    assert!(manifest_raw.contains("\"aiReadable\":false"));

    // Cache hit on exact metadata; miss on modified mtime.
    assert!(matches!(idx.get("doc_a", Some(120), Some(1000)), IndexLookup::Blocks(b) if b.len() == 1));
    assert!(matches!(idx.get("doc_a", Some(120), Some(1001)), IndexLookup::Miss));

    // Unlink folder f1 -> purges only doc_a.
    idx.purge_folder("f1");
    assert!(matches!(idx.get("doc_a", Some(120), Some(1000)), IndexLookup::Miss));
    assert!(matches!(idx.get("doc_b", Some(240), Some(2000)), IndexLookup::Blocks(_)));

    assert!(idx.stats().bytes > 0);
    let freed = idx.clear();
    assert!(freed > 0);
    assert_eq!(idx.stats().doc_count, 0);
}

#[test]
fn doc_search_service_walks_streams_paginates_opens_and_handles_pdfs() {
    let dir = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(dir.path().join("cache"));

    // Link a folder with nested files, hidden file, cloud-only file, native-stub PDF, and Android-handoff PDF.
    bridge.add_tree("host://tree/work", "업무문서");
    bridge.set_next_pick_folder("host://tree/work");
    let files = Arc::new(MobileFileService::new(dir.path().to_path_buf(), bridge.clone()).unwrap());
    let picked_folder = files.bridge().pick_folder().unwrap();
    let folder_id = "f-work".to_string();
    files
        .folder_store()
        .update(|list| {
            list.push(crate::storage::home::StoredFolder {
                id: folder_id.clone(),
                uri: picked_folder.uri.clone(),
                name: picked_folder.name.clone(),
                added_at: 1,
            });
            Ok(())
        })
        .unwrap();

    // Create 60 matching sentences in one MD file to test pagination (> 50 inline).
    let long_md: String = (1..=60)
        .map(|i| format!("문장 {i}에는 위약금 조항이 들어 있습니다."))
        .collect::<Vec<_>>()
        .join("\n");
    bridge.add_tree_file(
        "host://tree/work",
        "계약/약관.md",
        long_md.as_bytes(),
        "text/markdown",
        5000,
    );
    // Hidden file should be ignored by walk.
    bridge.add_tree_file(
        "host://tree/work",
        ".hidden/secret.txt",
        "위약금 숨김".as_bytes(),
        "text/plain",
        4000,
    );
    // Cloud-only file should be reported as skipped without reading.
    let cloud_uri = bridge.add_tree_file(
        "host://tree/work",
        "클라우드.md",
        "위약금".as_bytes(),
        "text/markdown",
        3000,
    );
    bridge.mark_uri_cloud_only(&cloud_uri);

    // Native PDFKit stubbed PDF (iOS path) + Android worker PDF (no stub).
    let ios_pdf_bytes = b"%PDF-1.4 ios-native-stub";
    bridge.set_pdf_text_stub(
        ios_pdf_bytes,
        NativePdfTextResult {
            status: "ok".to_string(),
            page_count: 1,
            pages: vec![NativePdfPageText {
                page: 2,
                text: "PDF 본문에 위약금 면제 사유가 있습니다.".to_string(),
            }],
        },
    );
    bridge.add_tree_file(
        "host://tree/work",
        "native.pdf",
        ios_pdf_bytes,
        "application/pdf",
        6000,
    );
    let android_pdf_bytes = b"%PDF-1.4 android-worker-bytes-0123456789";
    bridge.add_tree_file(
        "host://tree/work",
        "worker.pdf",
        android_pdf_bytes,
        "application/pdf",
        7000,
    );

    let svc = Arc::new(DocSearchService::new(dir.path().to_path_buf(), files.clone()));
    let events: Arc<Mutex<Vec<DocSearchEvent>>> = Arc::new(Mutex::new(Vec::new()));
    let events_sink = events.clone();

    let resp = svc
        .start_search(
            StartSearchRequest {
                scope: SearchScope::Folder {
                    folder_id: folder_id.clone(),
                    sub_path: vec![],
                    label: Some("업무문서".to_string()),
                },
                terms: vec!["위약금".to_string()],
                raw_query: None,
                options: SearchOptions::default(),
            },
            Arc::new(move |ev| {
                events_sink.lock().unwrap().push(ev);
            }),
        )
        .unwrap();

    // Wait for `PdfNeeded` event for `worker.pdf`, verify raw & range reads, then submit pages.
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut pending_pdf_doc_id = None;
    while Instant::now() < deadline {
        {
            let guard = events.lock().unwrap();
            for ev in guard.iter() {
                if let DocSearchEvent::PdfNeeded { pdf, .. } = ev {
                    pending_pdf_doc_id = Some(pdf.doc_id.clone());
                    break;
                }
            }
        }
        if pending_pdf_doc_id.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    let pdf_doc_id = pending_pdf_doc_id.expect("expected PdfNeeded for worker.pdf");
    let raw = svc.read_pending_pdf(&resp.job_id, &pdf_doc_id).unwrap();
    assert_eq!(raw, android_pdf_bytes);
    let slice = svc.read_pending_pdf_range(&resp.job_id, &pdf_doc_id, 5, 4).unwrap();
    assert_eq!(slice, b"1.4 ");

    svc.submit_pdf_pages(SubmitPdfPagesPayload {
        job_id: resp.job_id.clone(),
        doc_id: pdf_doc_id,
        status: PdfExtractStatus::Scanned,
        pages: vec![],
    })
    .unwrap();

    // Wait for `Finished`.
    let mut finished = None;
    while Instant::now() < deadline {
        {
            let guard = events.lock().unwrap();
            for ev in guard.iter() {
                if let DocSearchEvent::Finished { progress } = ev {
                    finished = Some(progress.clone());
                    break;
                }
            }
        }
        if finished.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    let fin = finished.expect("expected Finished event");
    assert_eq!(fin.phase, SearchPhase::Done);
    assert_eq!(fin.total_files, 4); // hidden file excluded
    assert_eq!(fin.matched_docs, 2); // 약관.md + native.pdf
    assert_eq!(fin.total_hits, 61);
    assert_eq!(fin.skipped_count, 2); // 클라우드.md (cloud_only) + worker.pdf (scanned_pdf)

    // Verify pagination for 약관.md
    let md_doc_id = events
        .lock()
        .unwrap()
        .iter()
        .find_map(|ev| match ev {
            DocSearchEvent::DocResult { doc, .. } if doc.name == "약관.md" => {
                assert_eq!(doc.hit_count, 60);
                assert_eq!(doc.hits.len(), 50);
                Some(doc.doc_id.clone())
            }
            _ => None,
        })
        .expect("약관.md result");

    let page2 = svc.get_page(&resp.job_id, &md_doc_id, 50, 50).unwrap();
    assert_eq!(page2.hits.len(), 10);
    assert_eq!(page2.total_hits, 60);
    assert!(matches!(page2.hits[0].location, DocumentJumpTarget::Text { line_number: 51, .. }));

    // Verify opaque doc opening works without leaking raw URI
    let session = svc.open_doc(&resp.job_id, &md_doc_id).unwrap();
    assert_eq!(session.name, "약관.md");
    assert_eq!(session.format, MobileDocFormat::Md);

    // Presets round-trip
    let saved = svc
        .save_presets(vec![KeywordPreset {
            id: "p1".to_string(),
            name: "계약 검토".to_string(),
            terms: vec!["위약금".to_string(), "해지".to_string()],
            mode: SearchQueryMode::Or,
            ignore_whitespace: false,
            whole_word: false,
            created_at: 100,
        }])
        .unwrap();
    assert_eq!(saved.len(), 1);
    assert_eq!(svc.get_presets().len(), 1);
}

#[test]
fn real_hwp5_fixtures_extract_clean_text_and_skip_password_locked_files() {
    let manifest_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let hwp_fixtures_dir = manifest_dir
        .join("..")
        .join("..")
        .join("hwp")
        .join("tests")
        .join("fixtures");
    let pw_fixtures_dir = manifest_dir.join("tests").join("fixtures").join("hwp-password");
    let cancelled = AtomicBool::new(false);

    let expected_rhwp_phrases: [(&str, &[&str]); 4] = [
        (
            "nested-form.hwp",
            &["교과협의록", "2026학년도 2학기 교수학습 및 평가 운영 계획"],
        ),
        (
            "textbox-table.hwp",
            &["글상자 안의 표 견본", "상자-0", "상자-3", "본문 문단"],
        ),
        ("memo.hwp", &["본문 메모 앵커", "상자 글", "표칸"]),
        (
            "format-copy-table.hwp",
            &["표 위의 글", "이름 칸 1", "일반 칸 2", "표 아래의 글"],
        ),
    ];

    for (name, phrases) in expected_rhwp_phrases {
        let path = hwp_fixtures_dir.join(name);
        if !path.exists() {
            continue;
        }
        let outcome = extract_hwp_or_hwpx(&path, false, &cancelled).unwrap();
        let ExtractOutcome::Ok(blocks) = outcome else {
            panic!("expected ok extraction for real HWP5 fixture {name}");
        };
        assert!(
            !blocks.is_empty(),
            "expected non-empty extracted blocks from real HWP5 fixture {name}"
        );
        let joined: String = blocks.iter().map(|b| b.text.as_str()).collect::<Vec<_>>().join("\n");
        for phrase in phrases {
            assert!(
                joined.contains(phrase),
                "expected pure-Rust HWP5 extractor to match rhwp plain-text phrase {phrase:?} in {name}, got: {joined:?}"
            );
        }
        // Ensure no leaked private/control characters from HWP5 inline/extended controls.
        assert!(
            !joined.chars().any(|c| (c as u32) < 0x20 && c != '\n' && c != '\t'),
            "found raw control char in extracted text of {name}"
        );
    }

    for locked_name in ["nested-form.app-locked.hwp", "nested-form.engine-locked.hwp"] {
        let path = pw_fixtures_dir.join(locked_name);
        if !path.exists() {
            continue;
        }
        let outcome = extract_hwp_or_hwpx(&path, false, &cancelled).unwrap();
        assert!(
            matches!(outcome, ExtractOutcome::Skipped(SkipReason::Encrypted)),
            "expected password-locked {locked_name} to be skipped as Encrypted, got {outcome:?}"
        );
    }
}

#[test]
fn large_folder_cold_and_warm_search_benchmark_stays_fast_and_compact() {
    let dir = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(dir.path().join("cache"));
    let tree_uri = "content://tree/large-bench";
    bridge.add_tree(tree_uri, "대용량 폴더");

    // 120 multi-format docs (60 MD, 30 HWPX, 30 DOCX), ~12,000 sentences total
    let md_body = (0..100)
        .map(|i| {
            if i % 10 == 0 {
                format!("제{i}조 임대차 계약 해지 시 위약금 10%와 보증금 반환 기한을 준수한다.")
            } else {
                format!("일반 조항 {i}번은 표준 업무 절차 및 품질 검수 기준을 정의합니다.")
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let hwpx_xml = format!(
        "<hs:sec>{}</hs:sec>",
        (0..60)
            .map(|i| if i % 12 == 0 {
                format!("<hp:p><hp:run><hp:t>문단 {i}. 위약금 산정 및 손해 배상 책임 기준.</hp:t></hp:run></hp:p>")
            } else {
                format!("<hp:p><hp:run><hp:t>문단 {i}. 일반 행정 안내 사항입니다.</hp:t></hp:run></hp:p>")
            })
            .collect::<String>()
    );
    let hwpx_bytes = build_zip(&[
        ("META-INF/manifest.xml", b"<manifest/>"),
        ("Contents/section0.xml", hwpx_xml.as_bytes()),
    ]);
    let docx_xml = format!(
        "<w:document><w:body>{}</w:body></w:document>",
        (0..60)
            .map(|i| if i % 12 == 0 {
                format!("<w:p><w:r><w:t>조항 {i}. 보증금 환급 및 계약 갱신 조건.</w:t></w:r></w:p>")
            } else {
                format!("<w:p><w:r><w:t>조항 {i}. 일반 사내 업무 지침 내용입니다.</w:t></w:r></w:p>")
            })
            .collect::<String>()
    );
    let docx_bytes = build_zip(&[("word/document.xml", docx_xml.as_bytes())]);

    for i in 0..60 {
        bridge.add_tree_file(
            tree_uri,
            &format!("md/doc_{i:03}.md"),
            md_body.as_bytes(),
            "text/markdown",
            1000 + i as i64,
        );
    }
    for i in 0..30 {
        bridge.add_tree_file(
            tree_uri,
            &format!("hwp/doc_{i:03}.hwpx"),
            &hwpx_bytes,
            "application/hwp+zip",
            2000 + i as i64,
        );
    }
    for i in 0..30 {
        bridge.add_tree_file(
            tree_uri,
            &format!("docx/doc_{i:03}.docx"),
            &docx_bytes,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            3000 + i as i64,
        );
    }
    bridge.grant_tree_for_test(tree_uri);

    let files = Arc::new(
        MobileFileService::new(dir.path().to_path_buf(), bridge.clone()).unwrap(),
    );
    let folder_id = "bench-folder".to_string();
    files
        .folder_store()
        .update(|list| {
            list.push(crate::storage::home::StoredFolder {
                id: folder_id.clone(),
                uri: tree_uri.to_string(),
                name: "대용량 폴더".to_string(),
                added_at: 1,
            });
            Ok(())
        })
        .unwrap();
    let svc = Arc::new(DocSearchService::new(dir.path().to_path_buf(), files));

    let run_once = |svc: &Arc<DocSearchService>| {
        let events = Arc::new(Mutex::new(Vec::new()));
        let sink_events = Arc::clone(&events);
        let t0 = Instant::now();
        let req = StartSearchRequest {
            scope: SearchScope::Folder {
                folder_id: folder_id.clone(),
                sub_path: vec![],
                label: None,
            },
            terms: vec!["위약금".to_string(), "보증금".to_string()],
            raw_query: None,
            options: SearchOptions::default(),
        };
        let _ = svc
            .start_search(
                req,
                Arc::new(move |ev| {
                    sink_events.lock().unwrap().push(ev);
                }),
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            assert!(Instant::now() < deadline, "large folder search timed out");
            let fin = events.lock().unwrap().iter().find_map(|ev| match ev {
                DocSearchEvent::Finished { progress } => Some(progress.clone()),
                _ => None,
            });
            if let Some(p) = fin {
                return (t0.elapsed().as_millis(), p);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    };

    let (cold_ms, cold_p) = run_once(&svc);
    let (warm_ms, warm_p) = run_once(&svc);
    let stats = svc.index_stats();
    println!(
        "[BENCH 120 docs] cold={}ms warm={}ms matched_docs={} total_hits={} index_docs={} index_bytes={}",
        cold_ms, warm_ms, cold_p.matched_docs, cold_p.total_hits, stats.doc_count, stats.bytes
    );
    assert_eq!(cold_p.phase, SearchPhase::Done);
    assert_eq!(cold_p.total_files, 120);
    assert_eq!(cold_p.matched_docs, 120);
    assert_eq!(warm_p.matched_docs, 120);
    assert_eq!(warm_p.total_hits, cold_p.total_hits);
    assert_eq!(stats.doc_count, 120);
    assert!(stats.bytes > 0);
}

#[test]
fn large_text_file_streams_fast_with_fast_prefilter() {
    use crate::search::extract_text::stream_match_text_file;
    use std::io::Write;
    use std::time::Instant;

    let tmp = tempfile::tempdir().unwrap();
    let big_path = tmp.path().join("huge-5mb.txt");
    {
        let mut f = std::fs::File::create(&big_path).unwrap();
        writeln!(f, "1조: 중도 해지 시 위약금은 총액의 10%입니다.").unwrap();
        let filler = "이 문장은 검색어가 포함되지 않은 일반적인 회의록 본문 문장입니다. 2026-12-06 회의 내용 기록.\n";
        for _ in 0..55_000 {
            f.write_all(filler.as_bytes()).unwrap();
        }
        writeln!(f, "마지막 조항: 계약 만료 후 보증금을 전액 반환합니다.").unwrap();
    }
    let meta = std::fs::metadata(&big_path).unwrap();
    assert!(meta.len() > 5 * 1024 * 1024);

    let q = CompiledQuery::compile(
        &["위약금".to_string(), "보증금".to_string()],
        &SearchOptions::default(),
    )
    .unwrap();
    let cancel = AtomicBool::new(false);
    let t0 = Instant::now();
    let res = stream_match_text_file(&big_path, "big1", &q, &cancel)
        .unwrap()
        .unwrap();
    let ms = t0.elapsed().as_millis();
    println!("[BENCH 5MB txt stream] elapsed={}ms hits={}", ms, res.len());
    assert_eq!(res.len(), 2);
    assert!(res[0].sentence.contains("위약금"));
    assert!(res[1].sentence.contains("보증금"));
    assert!(ms < 5_000, "5MB streaming search took too long: {ms}ms");
}

#[test]
fn docx_and_html_occurrence_handles_or_duplicates_and_excluded_sentences() {
    // Case A: OR multiple terms -> each term counts its own occurrence independently.
    let or_blocks = vec![
        ExtractedBlock {
            text: "첫 문장은 위약금 조항입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 0 },
        },
        ExtractedBlock {
            text: "둘째 문장은 보증금 반환입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 1 },
        },
        ExtractedBlock {
            text: "셋째 문장은 추가 보증금 정산입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 2 },
        },
    ];
    let q_or = CompiledQuery::compile(
        &["위약금".to_string(), "보증금".to_string()],
        &SearchOptions::default(),
    )
    .unwrap();
    let hits_or = match_blocks("d-or", &or_blocks, &q_or);
    assert_eq!(hits_or.len(), 3);
    assert!(matches!(hits_or[0].location, DocumentJumpTarget::Docx { occurrence: Some(0), .. }));
    assert!(matches!(hits_or[1].location, DocumentJumpTarget::Docx { occurrence: Some(0), .. }));
    assert!(matches!(hits_or[2].location, DocumentJumpTarget::Docx { occurrence: Some(1), .. }));

    // Case B: Same word appears twice in sentence 1 -> sentence 2 must get occurrence = 2!
    let dup_blocks = vec![
        ExtractedBlock {
            text: "확인 후 재확인 합니다. 최종 확인 결과입니다.".to_string(),
            locator: BlockLocator::Html { block_index: 0 },
        },
    ];
    let q_dup = CompiledQuery::compile(&["확인".to_string()], &SearchOptions::default()).unwrap();
    let hits_dup = match_blocks("d-dup", &dup_blocks, &q_dup);
    assert_eq!(hits_dup.len(), 2);
    assert!(matches!(hits_dup[0].location, DocumentJumpTarget::Html { occurrence: Some(0), .. }));
    assert!(matches!(hits_dup[1].location, DocumentJumpTarget::Html { occurrence: Some(2), .. }));

    // Case C: Excluded sentence still contains the word in the rendered doc -> matched sentence gets occurrence = 1!
    let excl_blocks = vec![
        ExtractedBlock {
            text: "위약금 초안 문구입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 0 },
        },
        ExtractedBlock {
            text: "위약금 최종 확정 문구입니다.".to_string(),
            locator: BlockLocator::Docx { block_index: 1 },
        },
    ];
    let q_excl = CompiledQuery::compile(
        &["위약금".to_string(), "-초안".to_string()],
        &SearchOptions::default(),
    )
    .unwrap();
    let hits_excl = match_blocks("d-excl", &excl_blocks, &q_excl);
    assert_eq!(hits_excl.len(), 1);
    assert!(matches!(hits_excl[0].location, DocumentJumpTarget::Docx { occurrence: Some(1), .. }));
}

#[test]
fn whole_word_allows_korean_particles_and_blocks_leading_prefix_and_english_suffix() {
    let blocks = vec![
        ExtractedBlock {
            text: "확인이 필요합니다. 확인합니다. 재확인 대상입니다. pay now or payment later.".to_string(),
            locator: BlockLocator::Text {
                line_number: 1,
                char_offset: 0,
            },
        },
    ];
    let opts = SearchOptions {
        whole_word: true,
        ..SearchOptions::default()
    };
    let q_ko = CompiledQuery::compile(&["확인".to_string()], &opts).unwrap();
    let hits_ko = match_blocks("d-ko", &blocks, &q_ko);
    assert_eq!(hits_ko.len(), 2, "expected 확인이 & 확인합니다, excluding 재확인");
    assert!(hits_ko[0].sentence.contains("확인이"));
    assert!(hits_ko[1].sentence.contains("확인합니다"));

    let q_en = CompiledQuery::compile(&["pay".to_string()], &opts).unwrap();
    let hits_en = match_blocks("d-en", &blocks, &q_en);
    assert_eq!(hits_en.len(), 1);
    assert_eq!(hits_en[0].highlights.len(), 1, "must match 'pay' only, not 'payment'");
}

#[test]
fn crlf_text_offsets_match_lf_normalized_editor_offsets() {
    use crate::search::extract_text::extract_text_file;

    let tmp = tempfile::tempdir().unwrap();
    let p = tmp.path().join("crlf.md");
    let raw = "첫줄입니다\r\n둘째줄 위약금 확인\r\n셋째줄 보증금 반환";
    std::fs::write(&p, raw.as_bytes()).unwrap();

    let cancel = AtomicBool::new(false);
    let ExtractOutcome::Ok(blocks) = extract_text_file(&p, &cancel).unwrap() else {
        panic!("expected text blocks");
    };
    let q = CompiledQuery::compile(
        &["위약금".to_string(), "보증금".to_string()],
        &SearchOptions::default(),
    )
    .unwrap();
    let hits = match_blocks("d-crlf", &blocks, &q);
    assert_eq!(hits.len(), 2);

    let normalized = raw.replace("\r\n", "\n");
    let expected_pen: usize = normalized[..normalized.find("위약금").unwrap()]
        .chars()
        .map(char::len_utf16)
        .sum();
    let expected_dep: usize = normalized[..normalized.find("보증금").unwrap()]
        .chars()
        .map(char::len_utf16)
        .sum();
    assert!(matches!(
        hits[0].location,
        DocumentJumpTarget::Text { line_number: 2, char_offset, char_length: 3, .. }
            if char_offset == expected_pen
    ));
    assert!(matches!(
        hits[1].location,
        DocumentJumpTarget::Text { line_number: 3, char_offset, char_length: 3, .. }
            if char_offset == expected_dep
    ));
}

#[test]
fn hwpx_table_cells_mark_nested_and_omit_body_offsets() {
    use crate::search::extract_hwp::extract_hwpx_file;

    let tmp = tempfile::tempdir().unwrap();
    let hwpx = tmp.path().join("table.hwpx");
    {
        let f = std::fs::File::create(&hwpx).unwrap();
        let mut z = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("Contents/section0.xml", opts).unwrap();
        z.write_all(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>본문 위약금 조항입니다.</hp:t></hp:run></hp:p>
  <hp:p>
    <hp:tbl><hp:tr><hp:tc><hp:subList>
      <hp:p><hp:run><hp:t>표 안쪽 위약금 항목</hp:t></hp:run></hp:p>
    </hp:subList></hp:tc></hp:tr></hp:tbl>
  </hp:p>
</hs:sec>"#
                .as_bytes(),
        )
        .unwrap();
        z.finish().unwrap();
    }

    let cancel = AtomicBool::new(false);
    let ExtractOutcome::Ok(blocks) = extract_hwpx_file(&hwpx, &cancel).unwrap() else {
        panic!("expected hwpx blocks");
    };
    let q = CompiledQuery::compile(&["위약금".to_string()], &SearchOptions::default()).unwrap();
    let hits = match_blocks("d-hwpx", &blocks, &q);
    assert_eq!(hits.len(), 2);
    assert!(matches!(
        hits[0].location,
        DocumentJumpTarget::Hwp { offset: Some(_), length: Some(3), .. }
    ));
    assert!(matches!(
        hits[1].location,
        DocumentJumpTarget::Hwp { offset: None, length: None, .. }
    ));
}

#[test]
fn pdf_backpressure_caps_staged_cache_and_folder_unlink_prevents_index_revival() {
    use crate::search::types::{PdfExtractedPagePayload, PendingPdfExtract};
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};

    let tmp = tempfile::tempdir().unwrap();
    let app_dir = tmp.path().join("app");
    std::fs::create_dir_all(&app_dir).unwrap();

    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(tmp.path().join("cache"));
    let tree_uri = "content://tree/pdf-backpressure";
    bridge.add_tree(tree_uri, "PDFs");
    for i in 1..=5 {
        bridge.add_tree_file(
            tree_uri,
            &format!("doc_{i}.pdf"),
            b"%PDF-1.4\n%%EOF\n",
            "application/pdf",
            1000 + i as i64,
        );
    }
    bridge.grant_tree_for_test(tree_uri);

    let files = Arc::new(MobileFileService::new(app_dir.clone(), bridge.clone()).unwrap());
    let folder_id = "pdf-bp-folder".to_string();
    files
        .folder_store()
        .update(|list| {
            list.push(crate::storage::home::StoredFolder {
                id: folder_id.clone(),
                uri: tree_uri.to_string(),
                name: "PDFs".to_string(),
                added_at: 1,
            });
            Ok(())
        })
        .unwrap();
    let svc = Arc::new(DocSearchService::new(app_dir.clone(), files.clone()));

    let pending_queue = Arc::new(Mutex::new(Vec::<PendingPdfExtract>::new()));
    let finished = Arc::new(AtomicBool::new(false));
    let q_sink = pending_queue.clone();
    let fin_sink = finished.clone();

    let resp = svc
        .start_search(
            StartSearchRequest {
                scope: SearchScope::Folder {
                    folder_id: folder_id.clone(),
                    sub_path: vec![],
                    label: None,
                },
                terms: vec!["위약금".to_string()],
                raw_query: None,
                options: SearchOptions::default(),
            },
            Arc::new(move |ev| match ev {
                DocSearchEvent::PdfNeeded { pdf, .. } => {
                    q_sink.lock().unwrap().push(pdf);
                }
                DocSearchEvent::Finished { .. } => {
                    fin_sink.store(true, Ordering::Release);
                }
                _ => {}
            }),
        )
        .unwrap();

    // Wait briefly so workers fill up to the backpressure window (max 2 staged PDFs).
    std::thread::sleep(Duration::from_millis(120));
    let staged_before_submit = pending_queue.lock().unwrap().len();
    assert!(
        staged_before_submit <= 2,
        "expected backpressure <= 2 pending PDFs, got {staged_before_submit}"
    );

    // Drain all 5 PDFs one by one and confirm search completes cleanly.
    let mut processed = 0usize;
    let deadline = Instant::now() + Duration::from_secs(10);
    while !finished.load(Ordering::Acquire) {
        assert!(Instant::now() < deadline, "PDF backpressure search timed out");
        let next = pending_queue.lock().unwrap().pop();
        if let Some(pdf) = next {
            processed += 1;
            svc.submit_pdf_pages(SubmitPdfPagesPayload {
                job_id: resp.job_id.clone(),
                doc_id: pdf.doc_id,
                status: PdfExtractStatus::Ok,
                pages: vec![PdfExtractedPagePayload {
                    page: 1,
                    text: "위약금 검토 완료.".to_string(),
                    has_text_layer: true,
                }],
            })
            .unwrap();
        } else {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    assert_eq!(processed, 5);
    assert_eq!(svc.index_stats().doc_count, 5);

    // Verify batched manifest persisted and reloads cleanly on restart.
    let reloaded = SearchIndex::open(&app_dir, None);
    assert_eq!(reloaded.stats().doc_count, 5);

    // Unlink folder + purge, then verify late `put_blocks_if` cannot revive index entries.
    svc.cancel_searches_for_folder(&folder_id);
    files
        .folder_store()
        .update(|list| {
            list.retain(|f| f.id != folder_id);
            Ok(())
        })
        .unwrap();
    svc.purge_folder_index(&folder_id);
    assert_eq!(svc.index_stats().doc_count, 0);
    svc.index().put_blocks_if(
        "late-doc",
        &format!("folder:{folder_id}"),
        Some(100),
        Some(1000),
        &[],
        || files.folder_store().get(&folder_id).ok().flatten().is_some(),
    );
    assert_eq!(svc.index_stats().doc_count, 0);
}

#[test]
fn hwp_multi_cell_and_multi_section_occurrences_target_exact_cell() {
    use crate::search::extract_hwp::extract_hwpx_file;

    let tmp = tempfile::tempdir().unwrap();
    let hwpx = tmp.path().join("multi-sec-table.hwpx");
    {
        let f = std::fs::File::create(&hwpx).unwrap();
        let mut z = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("Contents/section0.xml", opts).unwrap();
        z.write_all(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>1구역 본문 위약금 첫 항목입니다.</hp:t></hp:run></hp:p>
  <hp:p>
    <hp:tbl><hp:tr>
      <hp:tc><hp:subList><hp:p><hp:run><hp:t>1구역 첫째 칸 위약금 10%</hp:t></hp:run></hp:p></hp:subList></hp:tc>
      <hp:tc><hp:subList><hp:p><hp:run><hp:t>1구역 둘째 칸 위약금 20%</hp:t></hp:run></hp:p></hp:subList></hp:tc>
    </hp:tr></hp:tbl>
  </hp:p>
</hs:sec>"#
                .as_bytes(),
        )
        .unwrap();
        z.start_file("Contents/section1.xml", opts).unwrap();
        z.write_all(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>2구역 본문 위약금 조항입니다.</hp:t></hp:run></hp:p>
  <hp:p>
    <hp:tbl><hp:tr>
      <hp:tc><hp:subList><hp:p><hp:run><hp:t>2구역 표 첫째 칸 위약금 30%</hp:t></hp:run></hp:p></hp:subList></hp:tc>
      <hp:tc><hp:subList><hp:p><hp:run><hp:t>2구역 표 둘째 칸 위약금 40%</hp:t></hp:run></hp:p></hp:subList></hp:tc>
    </hp:tr></hp:tbl>
  </hp:p>
</hs:sec>"#
                .as_bytes(),
        )
        .unwrap();
        z.finish().unwrap();
    }

    let cancel = AtomicBool::new(false);
    let ExtractOutcome::Ok(blocks) = extract_hwpx_file(&hwpx, &cancel).unwrap() else {
        panic!("expected hwpx blocks");
    };
    let q = CompiledQuery::compile(&["위약금".to_string()], &SearchOptions::default()).unwrap();
    let hits = match_blocks("d-multi", &blocks, &q);
    assert_eq!(hits.len(), 6);

    // Section 0: body (occ 0, sec_occ 0), cell 1 (occ 1, sec_occ 1), cell 2 (occ 2, sec_occ 2)
    assert!(matches!(
        hits[0].location,
        DocumentJumpTarget::Hwp { section: 0, offset: Some(_), section_occurrence: Some(0), occurrence: Some(0), .. }
    ));
    assert!(matches!(
        hits[1].location,
        DocumentJumpTarget::Hwp { section: 0, offset: None, section_occurrence: Some(1), occurrence: Some(1), .. }
    ));
    assert!(matches!(
        hits[2].location,
        DocumentJumpTarget::Hwp { section: 0, offset: None, section_occurrence: Some(2), occurrence: Some(2), .. }
    ));
    // Section 1: body (occ 3, sec_occ 0), cell 1 (occ 4, sec_occ 1), cell 2 (occ 5, sec_occ 2)
    assert!(matches!(
        hits[3].location,
        DocumentJumpTarget::Hwp { section: 1, offset: Some(_), section_occurrence: Some(0), occurrence: Some(3), .. }
    ));
    assert!(matches!(
        hits[4].location,
        DocumentJumpTarget::Hwp { section: 1, offset: None, section_occurrence: Some(1), occurrence: Some(4), .. }
    ));
    assert!(matches!(
        hits[5].location,
        DocumentJumpTarget::Hwp { section: 1, offset: None, section_occurrence: Some(2), occurrence: Some(5), .. }
    ));
}

#[test]
fn orphan_index_files_and_revoked_folder_indices_are_purged_on_startup() {
    let tmp = tempfile::tempdir().unwrap();
    let app_dir = tmp.path().join("app");
    std::fs::create_dir_all(&app_dir).unwrap();

    // 1. Orphan `.z` + stray `.tmp` cleanup when SearchIndex::open runs.
    {
        let idx = SearchIndex::open(&app_dir, None);
        let blocks = vec![ExtractedBlock {
            text: "유효한 문서".to_string(),
            locator: BlockLocator::Text {
                line_number: 1,
                char_offset: 0,
            },
        }];
        idx.put_blocks("valid_doc", "folder:keep", Some(100), Some(1000), &blocks);
        idx.flush();
        std::fs::write(idx.dir().join("docs").join("orphan_crash.z"), b"stale").unwrap();
        std::fs::write(idx.dir().join(".manifest.json.99.tmp"), b"partial").unwrap();
    }
    let reopened = SearchIndex::open(&app_dir, None);
    assert!(!reopened.dir().join("docs").join("orphan_crash.z").exists());
    assert!(!reopened.dir().join(".manifest.json.99.tmp").exists());
    assert!(reopened.dir().join("docs").join("valid_doc.z").exists());
    drop(reopened);

    // 2. Folder whose OS grant was revoked outside the app is purged on DocSearchService::new.
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(tmp.path().join("cache"));
    let tree_revoked = "content://tree/revoked-folder";
    let tree_alive = "content://tree/alive-folder";
    bridge.add_tree(tree_revoked, "Revoked");
    bridge.add_tree(tree_alive, "Alive");
    bridge.grant_tree_for_test(tree_revoked);
    bridge.grant_tree_for_test(tree_alive);

    let files = Arc::new(MobileFileService::new(app_dir.clone(), bridge.clone()).unwrap());
    files
        .folder_store()
        .update(|list| {
            list.push(crate::storage::home::StoredFolder {
                id: "f-revoked".to_string(),
                uri: tree_revoked.to_string(),
                name: "Revoked".to_string(),
                added_at: 1,
            });
            list.push(crate::storage::home::StoredFolder {
                id: "f-alive".to_string(),
                uri: tree_alive.to_string(),
                name: "Alive".to_string(),
                added_at: 2,
            });
            Ok(())
        })
        .unwrap();

    let svc1 = DocSearchService::new(app_dir.clone(), files.clone());
    let sample_blocks = vec![ExtractedBlock {
        text: "기밀 계약 문구".to_string(),
        locator: BlockLocator::Text {
            line_number: 1,
            char_offset: 0,
        },
    }];
    svc1.index()
        .put_blocks("revoked_doc", "folder:f-revoked", Some(50), Some(1000), &sample_blocks);
    svc1.index()
        .put_blocks("alive_doc", "folder:f-alive", Some(50), Some(1000), &sample_blocks);
    svc1.index().flush();
    assert_eq!(svc1.index_stats().doc_count, 2);
    drop(svc1);

    // OS revokes persisted permission for `f-revoked` without user unlinking it in-app.
    bridge.revoke_tree(tree_revoked);

    // Next startup must purge `f-revoked` (and unlinked `keep`) immediately, keeping only `f-alive`.
    let svc2 = DocSearchService::new(app_dir.clone(), files.clone());
    assert_eq!(svc2.index_stats().doc_count, 1);
    assert!(matches!(
        svc2.index().get("revoked_doc", Some(50), Some(1000)),
        IndexLookup::Miss
    ));
    assert!(matches!(
        svc2.index().get("alive_doc", Some(50), Some(1000)),
        IndexLookup::Blocks(_)
    ));
    assert!(!svc2.index().dir().join("docs").join("revoked_doc.z").exists());
}
