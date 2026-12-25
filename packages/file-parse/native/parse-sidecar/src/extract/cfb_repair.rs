//! In-memory repair for Compound File Binary (CFB / OLE2) directory trees whose
//! sibling links violate MS-CFB shortlex name ordering or form cycles.
//!
//! Kept in lockstep with `apps/sheets/native/xlsx-engine/src/cfb_repair.rs`;
//! the two sidecars stay independent without adding a shared path crate.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet, VecDeque};

const OLE2_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
const BYTE_ORDER_MARK: u16 = 0xFFFE;
const DIR_ENTRY_LEN: usize = 128;
const NUM_HEADER_DIFAT_SLOTS: usize = 109;

const MAX_REGULAR_SECTOR: u32 = 0xFFFF_FFFA;
const END_OF_CHAIN: u32 = 0xFFFF_FFFE;
const FREE_SECTOR: u32 = 0xFFFF_FFFF;

const OBJ_TYPE_STORAGE: u8 = 1;
const OBJ_TYPE_STREAM: u8 = 2;
const OBJ_TYPE_ROOT: u8 = 5;
const COLOR_BLACK: u8 = 1;
const ROOT_STREAM_ID: u32 = 0;
const NO_STREAM: u32 = 0xFFFF_FFFF;

/// Exceptional simple-uppercase mappings matching `cfb`'s `CaseMapper`, sorted
/// by input scalar value for binary search without heap allocation.
const UPPERCASE_EXCEPTIONS: &[(char, char)] = &[
    ('ß', 'ß'),
    ('ŉ', 'ŉ'),
    ('ƛ', 'ƛ'),
    ('ǰ', 'ǰ'),
    ('ɤ', 'ɤ'),
    ('ΐ', 'ΐ'),
    ('ΰ', 'ΰ'),
    ('և', 'և'),
    ('ᲊ', 'ᲊ'),
    ('ẖ', 'ẖ'),
    ('ẗ', 'ẗ'),
    ('ẘ', 'ẘ'),
    ('ẙ', 'ẙ'),
    ('ẚ', 'ẚ'),
    ('ὐ', 'ὐ'),
    ('ὒ', 'ὒ'),
    ('ὔ', 'ὔ'),
    ('ὖ', 'ὖ'),
    ('ᾀ', 'ᾈ'),
    ('ᾁ', 'ᾉ'),
    ('ᾂ', 'ᾊ'),
    ('ᾃ', 'ᾋ'),
    ('ᾄ', 'ᾌ'),
    ('ᾅ', 'ᾍ'),
    ('ᾆ', 'ᾎ'),
    ('ᾇ', 'ᾏ'),
    ('ᾈ', 'ᾈ'),
    ('ᾉ', 'ᾉ'),
    ('ᾊ', 'ᾊ'),
    ('ᾋ', 'ᾋ'),
    ('ᾌ', 'ᾌ'),
    ('ᾍ', 'ᾍ'),
    ('ᾎ', 'ᾎ'),
    ('ᾏ', 'ᾏ'),
    ('ᾐ', 'ᾘ'),
    ('ᾑ', 'ᾙ'),
    ('ᾒ', 'ᾚ'),
    ('ᾓ', 'ᾛ'),
    ('ᾔ', 'ᾜ'),
    ('ᾕ', 'ᾝ'),
    ('ᾖ', 'ᾞ'),
    ('ᾗ', 'ᾟ'),
    ('ᾘ', 'ᾘ'),
    ('ᾙ', 'ᾙ'),
    ('ᾚ', 'ᾚ'),
    ('ᾛ', 'ᾛ'),
    ('ᾜ', 'ᾜ'),
    ('ᾝ', 'ᾝ'),
    ('ᾞ', 'ᾞ'),
    ('ᾟ', 'ᾟ'),
    ('ᾠ', 'ᾨ'),
    ('ᾡ', 'ᾩ'),
    ('ᾢ', 'ᾪ'),
    ('ᾣ', 'ᾫ'),
    ('ᾤ', 'ᾬ'),
    ('ᾥ', 'ᾭ'),
    ('ᾦ', 'ᾮ'),
    ('ᾧ', 'ᾯ'),
    ('ᾨ', 'ᾨ'),
    ('ᾩ', 'ᾩ'),
    ('ᾪ', 'ᾪ'),
    ('ᾫ', 'ᾫ'),
    ('ᾬ', 'ᾬ'),
    ('ᾭ', 'ᾭ'),
    ('ᾮ', 'ᾮ'),
    ('ᾯ', 'ᾯ'),
    ('ᾲ', 'ᾲ'),
    ('ᾳ', 'ᾼ'),
    ('ᾴ', 'ᾴ'),
    ('ᾶ', 'ᾶ'),
    ('ᾷ', 'ᾷ'),
    ('ᾼ', 'ᾼ'),
    ('ῂ', 'ῂ'),
    ('ῃ', 'ῌ'),
    ('ῄ', 'ῄ'),
    ('ῆ', 'ῆ'),
    ('ῇ', 'ῇ'),
    ('ῌ', 'ῌ'),
    ('ῒ', 'ῒ'),
    ('ΐ', 'ΐ'),
    ('ῖ', 'ῖ'),
    ('ῗ', 'ῗ'),
    ('ῢ', 'ῢ'),
    ('ΰ', 'ΰ'),
    ('ῤ', 'ῤ'),
    ('ῦ', 'ῦ'),
    ('ῧ', 'ῧ'),
    ('ῲ', 'ῲ'),
    ('ῳ', 'ῼ'),
    ('ῴ', 'ῴ'),
    ('ῶ', 'ῶ'),
    ('ῷ', 'ῷ'),
    ('ῼ', 'ῼ'),
    ('ꟍ', 'ꟍ'),
    ('ꟛ', 'ꟛ'),
    ('ﬀ', 'ﬀ'),
    ('ﬁ', 'ﬁ'),
    ('ﬂ', 'ﬂ'),
    ('ﬃ', 'ﬃ'),
    ('ﬄ', 'ﬄ'),
    ('ﬅ', 'ﬅ'),
    ('ﬆ', 'ﬆ'),
    ('ﬓ', 'ﬓ'),
    ('ﬔ', 'ﬔ'),
    ('ﬕ', 'ﬕ'),
    ('ﬖ', 'ﬖ'),
    ('ﬗ', 'ﬗ'),
    ('𐵰', '𐵰'),
    ('𐵱', '𐵱'),
    ('𐵲', '𐵲'),
    ('𐵳', '𐵳'),
    ('𐵴', '𐵴'),
    ('𐵵', '𐵵'),
    ('𐵶', '𐵶'),
    ('𐵷', '𐵷'),
    ('𐵸', '𐵸'),
    ('𐵹', '𐵹'),
    ('𐵺', '𐵺'),
    ('𐵻', '𐵻'),
    ('𐵼', '𐵼'),
    ('𐵽', '𐵽'),
    ('𐵾', '𐵾'),
    ('𐵿', '𐵿'),
    ('𐶀', '𐶀'),
    ('𐶁', '𐶁'),
    ('𐶂', '𐶂'),
    ('𐶃', '𐶃'),
    ('𐶄', '𐶄'),
    ('𐶅', '𐶅'),
];

fn cfb_uppercase_char(ch: char) -> char {
    if let Ok(idx) = UPPERCASE_EXCEPTIONS.binary_search_by_key(&ch, |&(k, _)| k) {
        return UPPERCASE_EXCEPTIONS[idx].1;
    }
    ch.to_uppercase().next().unwrap_or_default()
}

/// Compares two CFB directory entry names according to MS-CFB shortlex order
/// (matching `cfb`'s `compare_names` exactly): shorter UTF-16 code unit length
/// first, then case-insensitive uppercase comparison.
pub(crate) fn compare_cfb_names(left: &str, right: &str) -> Ordering {
    if left.is_ascii() && right.is_ascii() {
        match left.len().cmp(&right.len()) {
            Ordering::Equal => {
                for (a, b) in left.bytes().zip(right.bytes()) {
                    match a.to_ascii_uppercase().cmp(&b.to_ascii_uppercase()) {
                        Ordering::Equal => {}
                        other => return other,
                    }
                }
                Ordering::Equal
            }
            other => other,
        }
    } else {
        match left
            .encode_utf16()
            .count()
            .cmp(&right.encode_utf16().count())
        {
            Ordering::Equal => left
                .chars()
                .map(cfb_uppercase_char)
                .cmp(right.chars().map(cfb_uppercase_char)),
            other => other,
        }
    }
}

fn read_u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset.checked_add(2)?)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset.checked_add(4)?)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u64_le(bytes: &[u8], offset: usize) -> Option<u64> {
    let slice = bytes.get(offset..offset.checked_add(8)?)?;
    Some(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

fn write_u32_le_if_changed(bytes: &mut [u8], offset: usize, value: u32) -> bool {
    let encoded = value.to_le_bytes();
    if bytes[offset..offset + 4] != encoded {
        bytes[offset..offset + 4].copy_from_slice(&encoded);
        true
    } else {
        false
    }
}

struct RawDirEntry {
    offset: usize,
    name: Option<String>,
    obj_type: u8,
    left_sibling: u32,
    right_sibling: u32,
    child: u32,
    stream_len: u64,
}

fn decode_entry_name(bytes: &[u8], offset: usize) -> Option<String> {
    let name_len_bytes = read_u16_le(bytes, offset + 64)?;
    if name_len_bytes > 64 || !name_len_bytes.is_multiple_of(2) {
        return None;
    }
    let char_count = if name_len_bytes > 0 {
        (name_len_bytes / 2 - 1) as usize
    } else {
        0
    };
    let mut units = Vec::with_capacity(char_count);
    for idx in 0..char_count {
        units.push(read_u16_le(bytes, offset + idx * 2)?);
    }
    String::from_utf16(&units).ok()
}

fn build_balanced_bst(sorted: &[u32], links: &mut HashMap<u32, (u32, u32)>) -> u32 {
    if sorted.is_empty() {
        return NO_STREAM;
    }
    let mid = sorted.len() / 2;
    let node = sorted[mid];
    let left = build_balanced_bst(&sorted[..mid], links);
    let right = build_balanced_bst(&sorted[mid + 1..], links);
    links.insert(node, (left, right));
    node
}

/// Repairs malformed CFB directory sibling trees in place inside `bytes`.
///
/// Returns `true` if at least one directory byte was modified.
pub(crate) fn repair_directory_tree(bytes: &mut [u8]) -> bool {
    if bytes.len() < 512 || bytes[..8] != OLE2_MAGIC {
        return false;
    }
    let Some(version) = read_u16_le(bytes, 26) else {
        return false;
    };
    if read_u16_le(bytes, 28) != Some(BYTE_ORDER_MARK) {
        return false;
    }
    let Some(sector_shift) = read_u16_le(bytes, 30) else {
        return false;
    };
    let valid_shift = matches!((version, sector_shift), (3, 9) | (4, 12));
    if !valid_shift {
        return false;
    }
    let sector_size = 1usize << sector_shift;
    if bytes.len() < sector_size {
        return false;
    }
    let fat_entries_per_sector = sector_size / 4;
    let dir_entries_per_sector = sector_size / DIR_ENTRY_LEN;
    let stream_len_mask: u64 = if version == 3 {
        u64::from(u32::MAX)
    } else {
        u64::MAX
    };

    let sector_offset = |sector_id: u32| -> Option<usize> {
        if sector_id > MAX_REGULAR_SECTOR {
            return None;
        }
        let base = (sector_id as usize)
            .checked_add(1)?
            .checked_mul(sector_size)?;
        let end = base.checked_add(sector_size)?;
        (end <= bytes.len()).then_some(base)
    };

    let Some(num_fat_sectors) = read_u32_le(bytes, 44) else {
        return false;
    };
    let Some(first_dir_sector) = read_u32_le(bytes, 48) else {
        return false;
    };
    let Some(mut difat_sector) = read_u32_le(bytes, 68) else {
        return false;
    };
    if difat_sector == FREE_SECTOR {
        difat_sector = END_OF_CHAIN;
    }

    let mut difat = Vec::with_capacity(NUM_HEADER_DIFAT_SLOTS);
    for slot in 0..NUM_HEADER_DIFAT_SLOTS {
        let Some(entry) = read_u32_le(bytes, 76 + slot * 4) else {
            return false;
        };
        if entry == FREE_SECTOR {
            break;
        }
        if entry > MAX_REGULAR_SECTOR {
            return false;
        }
        difat.push(entry);
    }

    let mut seen_difat = HashSet::new();
    while difat_sector != END_OF_CHAIN && difat_sector != FREE_SECTOR {
        if !seen_difat.insert(difat_sector) {
            return false;
        }
        let Some(base) = sector_offset(difat_sector) else {
            return false;
        };
        for slot in 0..(fat_entries_per_sector - 1) {
            let Some(entry) = read_u32_le(bytes, base + slot * 4) else {
                return false;
            };
            if entry != FREE_SECTOR && entry > MAX_REGULAR_SECTOR {
                return false;
            }
            difat.push(entry);
        }
        let Some(next) = read_u32_le(bytes, base + (fat_entries_per_sector - 1) * 4) else {
            return false;
        };
        difat_sector = next;
    }

    while difat.len() > NUM_HEADER_DIFAT_SLOTS
        && difat.len() > num_fat_sectors as usize
        && difat.last() == Some(&0)
    {
        difat.pop();
    }
    while difat.last() == Some(&FREE_SECTOR) {
        difat.pop();
    }

    let mut fat = Vec::with_capacity(difat.len().saturating_mul(fat_entries_per_sector));
    for &fat_sector_id in &difat {
        let Some(base) = sector_offset(fat_sector_id) else {
            return false;
        };
        for slot in 0..fat_entries_per_sector {
            let Some(entry) = read_u32_le(bytes, base + slot * 4) else {
                return false;
            };
            fat.push(entry);
        }
    }

    let mut dir_sector_offsets = Vec::new();
    let mut seen_dir = HashSet::new();
    let mut current_dir = first_dir_sector;
    while current_dir != END_OF_CHAIN {
        if !seen_dir.insert(current_dir) {
            return false;
        }
        let Some(base) = sector_offset(current_dir) else {
            return false;
        };
        dir_sector_offsets.push(base);
        let Some(&next) = fat.get(current_dir as usize) else {
            return false;
        };
        current_dir = next;
    }

    if dir_sector_offsets.is_empty() {
        return false;
    }

    let mut entries = Vec::with_capacity(dir_sector_offsets.len() * dir_entries_per_sector);
    for base in dir_sector_offsets {
        for slot in 0..dir_entries_per_sector {
            let offset = base + slot * DIR_ENTRY_LEN;
            let obj_type = bytes[offset + 66];
            let Some(left_sibling) = read_u32_le(bytes, offset + 68) else {
                return false;
            };
            let Some(right_sibling) = read_u32_le(bytes, offset + 72) else {
                return false;
            };
            let Some(child) = read_u32_le(bytes, offset + 76) else {
                return false;
            };
            let Some(stream_len) = read_u64_le(bytes, offset + 120) else {
                return false;
            };
            let name = if matches!(obj_type, OBJ_TYPE_STORAGE | OBJ_TYPE_STREAM | OBJ_TYPE_ROOT) {
                decode_entry_name(bytes, offset)
            } else {
                None
            };
            entries.push(RawDirEntry {
                offset,
                name,
                obj_type,
                left_sibling,
                right_sibling,
                child,
                stream_len: stream_len & stream_len_mask,
            });
        }
    }

    if entries.is_empty() || entries[ROOT_STREAM_ID as usize].obj_type != OBJ_TYPE_ROOT {
        return false;
    }

    let mut global_visited = HashSet::new();
    global_visited.insert(ROOT_STREAM_ID);

    let mut storage_queue = VecDeque::new();
    storage_queue.push_back(ROOT_STREAM_ID);

    let mut new_child_for_storage: HashMap<u32, u32> = HashMap::new();
    let mut new_siblings_for_node: HashMap<u32, (u32, u32)> = HashMap::new();

    while let Some(storage_id) = storage_queue.pop_front() {
        let start_child = entries[storage_id as usize].child;
        let mut children: Vec<u32> = Vec::new();
        let mut stack = Vec::new();
        if start_child != NO_STREAM {
            stack.push(start_child);
        }
        while let Some(node_id) = stack.pop() {
            if node_id == NO_STREAM || (node_id as usize) >= entries.len() {
                continue;
            }
            if !global_visited.insert(node_id) {
                continue;
            }
            let entry = &entries[node_id as usize];
            if entry.obj_type != OBJ_TYPE_STORAGE && entry.obj_type != OBJ_TYPE_STREAM {
                continue;
            }
            if entry.name.is_none() {
                return false;
            }
            children.push(node_id);
            if entry.left_sibling != NO_STREAM {
                stack.push(entry.left_sibling);
            }
            if entry.right_sibling != NO_STREAM {
                stack.push(entry.right_sibling);
            }
            if entry.obj_type == OBJ_TYPE_STORAGE {
                storage_queue.push_back(node_id);
            }
        }

        children.sort_by(|&a, &b| {
            let ea = &entries[a as usize];
            let eb = &entries[b as usize];
            compare_cfb_names(
                ea.name.as_deref().unwrap_or(""),
                eb.name.as_deref().unwrap_or(""),
            )
            .then_with(|| eb.stream_len.cmp(&ea.stream_len))
            .then_with(|| a.cmp(&b))
        });

        let mut deduped: Vec<u32> = Vec::with_capacity(children.len());
        for node_id in children {
            let dup = deduped.last().is_some_and(|&prev| {
                compare_cfb_names(
                    entries[prev as usize].name.as_deref().unwrap_or(""),
                    entries[node_id as usize].name.as_deref().unwrap_or(""),
                ) == Ordering::Equal
            });
            if !dup {
                deduped.push(node_id);
            }
        }

        let new_root = build_balanced_bst(&deduped, &mut new_siblings_for_node);
        new_child_for_storage.insert(storage_id, new_root);
    }

    let mut changed = false;

    let root_off = entries[ROOT_STREAM_ID as usize].offset;
    if bytes[root_off + 67] != COLOR_BLACK {
        bytes[root_off + 67] = COLOR_BLACK;
        changed = true;
    }
    changed |= write_u32_le_if_changed(bytes, root_off + 68, NO_STREAM);
    changed |= write_u32_le_if_changed(bytes, root_off + 72, NO_STREAM);
    if let Some(&root_child) = new_child_for_storage.get(&ROOT_STREAM_ID) {
        changed |= write_u32_le_if_changed(bytes, root_off + 76, root_child);
    }

    for (&node_id, &(left, right)) in &new_siblings_for_node {
        let entry = &entries[node_id as usize];
        let off = entry.offset;
        if bytes[off + 67] != COLOR_BLACK {
            bytes[off + 67] = COLOR_BLACK;
            changed = true;
        }
        changed |= write_u32_le_if_changed(bytes, off + 68, left);
        changed |= write_u32_le_if_changed(bytes, off + 72, right);
        if entry.obj_type == OBJ_TYPE_STORAGE {
            let child = new_child_for_storage
                .get(&node_id)
                .copied()
                .unwrap_or(NO_STREAM);
            changed |= write_u32_le_if_changed(bytes, off + 76, child);
        } else if entry.obj_type == OBJ_TYPE_STREAM {
            changed |= write_u32_le_if_changed(bytes, off + 76, NO_STREAM);
        }
    }

    changed
}
