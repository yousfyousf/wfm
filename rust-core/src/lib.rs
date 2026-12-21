//! High-speed SLA duration, batch analytics, and deterministic hashing core for WFM.
//! Built with zero external dependencies so `cargo test` and WASM targets compile anywhere rapidly.

use core::slice;

pub mod video;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BatchDelaySummary {
    pub count: u32,
    pub total_minutes: u64,
    pub max_minutes: u32,
    pub delayed_over_sla_count: u32,
}

/// Calculates signed positive delay in minutes between two HH:MM timestamps,
/// automatically supporting overnight shifts past midnight (+1440m).
#[inline]
pub fn calculate_duration_minutes(
    start_hour: u32,
    start_minute: u32,
    end_hour: u32,
    end_minute: u32,
) -> i32 {
    if start_hour > 23 || end_hour > 23 || start_minute > 59 || end_minute > 59 {
        return -1;
    }
    let start_total = (start_hour * 60 + start_minute) as i32;
    let mut end_total = (end_hour * 60 + end_minute) as i32;
    if end_total < start_total {
        end_total += 24 * 60;
    }
    end_total - start_total
}

/// Parses an "HH:MM" byte slice and returns minutes from midnight, or None if invalid.
pub fn parse_hhmm(raw: &[u8]) -> Option<u32> {
    if raw.len() != 5 || raw[2] != b':' {
        return None;
    }
    let h1 = raw[0].checked_sub(b'0')?;
    let h2 = raw[1].checked_sub(b'0')?;
    let m1 = raw[3].checked_sub(b'0')?;
    let m2 = raw[4].checked_sub(b'0')?;
    if h1 > 9 || h2 > 9 || m1 > 9 || m2 > 9 {
        return None;
    }
    let hour = (h1 as u32) * 10 + (h2 as u32);
    let min = (m1 as u32) * 10 + (m2 as u32);
    if hour > 23 || min > 59 {
        return None;
    }
    Some(hour * 60 + min)
}

/// Computes duration minutes from ASCII "HH:MM" slices, handling midnight wraparound.
pub fn duration_from_hhmm(start: &[u8], end: &[u8]) -> i32 {
    let Some(s) = parse_hhmm(start) else {
        return -1;
    };
    let Some(e) = parse_hhmm(end) else {
        return -1;
    };
    calculate_duration_minutes(s / 60, s % 60, e / 60, e % 60)
}

/// Summarizes an array of delay minutes against an SLA threshold (in minutes).
pub fn summarize_delay_batch(delays: &[u32], sla_threshold_minutes: u32) -> BatchDelaySummary {
    let mut total: u64 = 0;
    let mut max_val: u32 = 0;
    let mut over_sla: u32 = 0;

    for &d in delays {
        total += d as u64;
        if d > max_val {
            max_val = d;
        }
        if d > sla_threshold_minutes {
            over_sla += 1;
        }
    }

    BatchDelaySummary {
        count: delays.len() as u32,
        total_minutes: total,
        max_minutes: max_val,
        delayed_over_sla_count: over_sla,
    }
}

/// Fast deterministic 64-bit FNV-1a hash for cache keys and deduplication fingerprints.
#[inline]
pub fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

// --- C-ABI / WebAssembly Exports ---

#[no_mangle]
pub extern "C" fn wfm_calculate_duration_minutes(
    start_hour: u32,
    start_minute: u32,
    end_hour: u32,
    end_minute: u32,
) -> i32 {
    calculate_duration_minutes(start_hour, start_minute, end_hour, end_minute)
}

/// # Safety
///
/// The caller guarantees that `ptr` points to a valid, initialized
/// byte region of at least `len` bytes, or is null. A null pointer
/// (or `len == 0`) is treated as an empty slice and hashed as such,
/// so the function never reads out of bounds.
#[no_mangle]
pub unsafe extern "C" fn wfm_fnv1a_64(ptr: *const u8, len: usize) -> u64 {
    if ptr.is_null() || len == 0 {
        return fnv1a_64(&[]);
    }
    let slice_bytes = slice::from_raw_parts(ptr, len);
    fnv1a_64(slice_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calculates_same_day_and_overnight_durations() {
        assert_eq!(calculate_duration_minutes(10, 5, 10, 20), 15);
        assert_eq!(calculate_duration_minutes(23, 50, 0, 15), 25);
        assert_eq!(calculate_duration_minutes(24, 0, 0, 10), -1);
        assert_eq!(duration_from_hhmm(b"23:45", b"00:15"), 30);
        assert_eq!(duration_from_hhmm(b"invalid", b"00:15"), -1);
    }

    #[test]
    fn summarizes_delay_batches_accurately() {
        let batch = [5u32, 12, 35, 0, 18];
        let summary = summarize_delay_batch(&batch, 15);
        assert_eq!(summary.count, 5);
        assert_eq!(summary.total_minutes, 70);
        assert_eq!(summary.max_minutes, 35);
        assert_eq!(summary.delayed_over_sla_count, 2);
    }

    #[test]
    fn computes_stable_fnv1a_64_hash() {
        assert_eq!(fnv1a_64(b"WO-2026-99"), 0xd4f1ff5665d4a609);
        assert_ne!(fnv1a_64(b"WO-2026-99"), fnv1a_64(b"WO-2026-100"));
    }
}
