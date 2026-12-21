//! Community-video rendition planning and adaptive quality decisions.
//!
//! This mirrors `src/utils/videoQuality.ts` rule-for-rule with shared test
//! vectors, so the same logic can run natively (desktop/server) or as WASM
//! without drifting from the TypeScript runtime. TypeScript remains the
//! runtime source of truth until a WASM/native build is wired into the
//! release pipeline (see docs/rust-and-bundle.md).

pub const MAX_INPUT_BYTES: u64 = 30 * 1024 * 1024;
pub const MAX_DURATION_SEC: u32 = 90;
pub const MAX_RENDITION_BYTES: u64 = 8 * 1024 * 1024;
pub const MAX_POST_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenditionPlan {
    pub height: u32,
    pub width: u32,
    pub video_bitrate_kbps: u32,
    pub audio_bitrate_kbps: u32,
}

const LADDER: [(u32, u32); 3] = [(720, 1400), (480, 800), (360, 400)];

fn even(n: f64) -> u32 {
    let rounded = (n / 2.0).round() as i64 * 2;
    rounded.max(2) as u32
}

pub fn estimate_rendition_bytes(plan: &RenditionPlan, duration_sec: u32) -> u64 {
    let kbps = (plan.video_bitrate_kbps + plan.audio_bitrate_kbps) as u64;
    kbps * 1000 * duration_sec as u64 / 8
}

/// Plan the rendition ladder: never upscale, weak devices get two
/// renditions, long clips drop heavy renditions to stay inside size caps.
/// Returns the number of plans written into `out` (max 3).
pub fn plan_renditions(
    source_width: u32,
    source_height: u32,
    has_audio: bool,
    weak_device: bool,
    duration_sec: u32,
    out: &mut [RenditionPlan; 3],
) -> usize {
    if source_width == 0 || source_height == 0 {
        return 0;
    }
    let aspect = source_width as f64 / source_height as f64;
    let mut targets: [(u32, u32); 3] = [(0, 0); 3];
    let mut count = 0usize;
    for (height, bitrate) in LADDER {
        if height <= source_height {
            targets[count] = (height, bitrate);
            count += 1;
        }
    }
    if count == 0 {
        targets[0] = (even(source_height as f64), 400);
        count = 1;
    }
    if weak_device && count > 2 {
        targets[1] = targets[count - 1];
        count = 2;
    }
    let audio = if has_audio { 64 } else { 0 };
    let mut plans: [RenditionPlan; 3] = [RenditionPlan {
        height: 0,
        width: 0,
        video_bitrate_kbps: 0,
        audio_bitrate_kbps: 0,
    }; 3];
    for i in 0..count {
        plans[i] = RenditionPlan {
            height: targets[i].0,
            width: even(targets[i].0 as f64 * aspect),
            video_bitrate_kbps: targets[i].1,
            audio_bitrate_kbps: audio,
        };
    }
    if duration_sec > 0 {
        while count > 1
            && (estimate_rendition_bytes(&plans[0], duration_sec) > MAX_RENDITION_BYTES
                || plans[..count]
                    .iter()
                    .map(|p| estimate_rendition_bytes(p, duration_sec))
                    .sum::<u64>()
                    > MAX_POST_BYTES)
        {
            plans.copy_within(1..count, 0);
            count -= 1;
        }
        if count >= 1 && estimate_rendition_bytes(&plans[0], duration_sec) > MAX_RENDITION_BYTES {
            let fit_kbps = (MAX_RENDITION_BYTES * 8 / duration_sec as u64 / 1000) as u32;
            plans[0].video_bitrate_kbps = fit_kbps
                .saturating_sub(plans[0].audio_bitrate_kbps)
                .max(250);
        }
    }
    out[..count].copy_from_slice(&plans[..count]);
    count
}

/// Bandwidth estimate in kbps. `downlink_mbps_x100` avoids floats at the
/// FFI boundary; `effective_type`: 0 unknown, 1 slow-2g, 2 2g, 3 3g, 4 4g.
/// Returns -1 when unknown (mirrors the TS `null`).
pub fn estimate_bandwidth_kbps(
    downlink_mbps_x100: u32,
    effective_type: u32,
    save_data: bool,
) -> i64 {
    if save_data {
        return 400;
    }
    if downlink_mbps_x100 > 0 {
        // 70% headroom, same as TS: round(mbps * 1000 * 0.7)
        return ((downlink_mbps_x100 as f64 / 100.0) * 700.0).round() as i64;
    }
    match effective_type {
        1 => 60,
        2 => 150,
        3 => 700,
        4 => 5000,
        _ => -1,
    }
}

/// Pick the best rendition index (ladder sorted tallest-first, as stored)
/// fitting `bandwidth_kbps`; -1 bandwidth = unknown -> start mid-ladder.
pub fn pick_rendition_index(heights: &[u32], bitrates_kbps: &[u32], bandwidth_kbps: i64) -> i32 {
    let n = heights.len().min(bitrates_kbps.len());
    if n == 0 {
        return -1;
    }
    if bandwidth_kbps < 0 {
        return 1.min(n - 1) as i32;
    }
    for i in 0..n {
        if (bitrates_kbps[i] as i64) <= bandwidth_kbps {
            return i as i32;
        }
    }
    (n - 1) as i32
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdaptDecision {
    Stay = 0,
    Downgrade = 1,
    Upgrade = 2,
}

/// Buffer-health adaptation with hysteresis (same thresholds as TS).
pub fn adapt_decision(
    current_height: u32,
    heights: &[u32],
    bitrates_kbps: &[u32],
    buffered_ahead_sec_x10: u32,
    stalled_recently: bool,
    bandwidth_kbps: i64,
) -> AdaptDecision {
    let has_lower = heights.iter().any(|&h| h < current_height);
    let higher = heights
        .iter()
        .zip(bitrates_kbps.iter())
        .filter(|(&h, _)| h > current_height)
        .min_by_key(|(&h, _)| h);
    if has_lower && (stalled_recently || buffered_ahead_sec_x10 < 20) {
        return AdaptDecision::Downgrade;
    }
    if let Some((_, &higher_bitrate)) = higher {
        if buffered_ahead_sec_x10 > 120
            && bandwidth_kbps >= 0
            && (bandwidth_kbps as f64) >= higher_bitrate as f64 * 1.6
        {
            return AdaptDecision::Upgrade;
        }
    }
    AdaptDecision::Stay
}

/// Parse `bytes=start-end` / `bytes=start-` / `bytes=-suffix` against a
/// size. Returns Some((start, end_inclusive)), None for full body, and
/// Err(()) for unsatisfiable — mirrors server/mediaStore.parseByteRange.
pub fn parse_byte_range(header: &str, size_bytes: u64) -> Result<Option<(u64, u64)>, ()> {
    let header = header.trim();
    if header.is_empty() || size_bytes == 0 {
        return Ok(None);
    }
    let Some(rest) = header.strip_prefix("bytes=") else {
        return Ok(None);
    };
    let Some((raw_start, raw_end)) = rest.split_once('-') else {
        return Ok(None);
    };
    if raw_start.is_empty() && raw_end.is_empty() {
        return Ok(None);
    }
    if raw_start.is_empty() {
        let suffix: u64 = raw_end.parse().map_err(|_| ())?;
        if suffix == 0 {
            return Err(());
        }
        return Ok(Some((size_bytes.saturating_sub(suffix), size_bytes - 1)));
    }
    let start: u64 = raw_start.parse().map_err(|_| ())?;
    if start >= size_bytes {
        return Err(());
    }
    let end = if raw_end.is_empty() {
        size_bytes - 1
    } else {
        let parsed: u64 = raw_end.parse().map_err(|_| ())?;
        parsed.min(size_bytes - 1)
    };
    if end < start {
        return Err(());
    }
    Ok(Some((start, end)))
}

// --- C-ABI / WebAssembly exports ---

/// Returns rendition count; writes heights/bitrates into caller buffers.
#[no_mangle]
pub unsafe extern "C" fn wfm_plan_renditions(
    source_width: u32,
    source_height: u32,
    has_audio: u32,
    weak_device: u32,
    duration_sec: u32,
    out_heights: *mut u32,
    out_bitrates_kbps: *mut u32,
) -> u32 {
    if out_heights.is_null() || out_bitrates_kbps.is_null() {
        return 0;
    }
    let mut plans = [RenditionPlan {
        height: 0,
        width: 0,
        video_bitrate_kbps: 0,
        audio_bitrate_kbps: 0,
    }; 3];
    let count = plan_renditions(
        source_width,
        source_height,
        has_audio != 0,
        weak_device != 0,
        duration_sec,
        &mut plans,
    );
    for i in 0..count {
        *out_heights.add(i) = plans[i].height;
        *out_bitrates_kbps.add(i) = plans[i].video_bitrate_kbps + plans[i].audio_bitrate_kbps;
    }
    count as u32
}

#[no_mangle]
pub extern "C" fn wfm_estimate_bandwidth_kbps(
    downlink_mbps_x100: u32,
    effective_type: u32,
    save_data: u32,
) -> i64 {
    estimate_bandwidth_kbps(downlink_mbps_x100, effective_type, save_data != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(w: u32, h: u32, audio: bool, weak: bool, dur: u32) -> ([RenditionPlan; 3], usize) {
        let mut out = [RenditionPlan {
            height: 0,
            width: 0,
            video_bitrate_kbps: 0,
            audio_bitrate_kbps: 0,
        }; 3];
        let n = plan_renditions(w, h, audio, weak, dur, &mut out);
        (out, n)
    }

    #[test]
    fn ladder_never_upscales_and_limits_weak_devices() {
        // Shared vectors with src/utils/videoQuality.test.ts
        let (plans, n) = plan(1920, 1080, true, false, 0);
        assert_eq!(n, 3);
        assert_eq!(
            [plans[0].height, plans[1].height, plans[2].height],
            [720, 480, 360]
        );
        assert_eq!(plans[0].width, 1280);

        let (plans, n) = plan(720, 1280, false, false, 0);
        assert_eq!(n, 3);
        assert_eq!(plans[0].width, 406);

        let (_, n) = plan(640, 360, true, false, 0);
        assert_eq!(n, 1);

        let (plans, n) = plan(1920, 1080, true, true, 0);
        assert_eq!(n, 2);
        assert_eq!([plans[0].height, plans[1].height], [720, 360]);
    }

    #[test]
    fn long_clips_drop_to_fit_size_caps() {
        let (plans, _) = plan(1280, 720, true, false, 0);
        assert_eq!(estimate_rendition_bytes(&plans[0], 60), 10_980_000);
        let (plans, n) = plan(1920, 1080, true, false, 90);
        assert_eq!(n, 1);
        assert_eq!(plans[0].height, 360);
    }

    #[test]
    fn bandwidth_and_pick_match_ts_vectors() {
        assert_eq!(estimate_bandwidth_kbps(5000, 4, true), 400);
        assert_eq!(estimate_bandwidth_kbps(1000, 0, false), 7000);
        assert_eq!(estimate_bandwidth_kbps(0, 3, false), 700);
        assert_eq!(estimate_bandwidth_kbps(0, 2, false), 150);
        assert_eq!(estimate_bandwidth_kbps(0, 0, false), -1);

        let heights = [720, 480, 360];
        let bitrates = [1464, 864, 464];
        assert_eq!(pick_rendition_index(&heights, &bitrates, 7000), 0);
        assert_eq!(pick_rendition_index(&heights, &bitrates, 1000), 1);
        assert_eq!(pick_rendition_index(&heights, &bitrates, 500), 2);
        assert_eq!(pick_rendition_index(&heights, &bitrates, 100), 2);
        assert_eq!(pick_rendition_index(&heights, &bitrates, -1), 1);
        assert_eq!(pick_rendition_index(&[], &[], 7000), -1);
    }

    #[test]
    fn adapt_decision_matches_ts_vectors() {
        let heights = [720, 480, 360];
        let bitrates = [1464, 864, 464];
        assert_eq!(
            adapt_decision(720, &heights, &bitrates, 80, true, 7000),
            AdaptDecision::Downgrade
        );
        assert_eq!(
            adapt_decision(480, &heights, &bitrates, 10, false, 7000),
            AdaptDecision::Downgrade
        );
        assert_eq!(
            adapt_decision(360, &heights, &bitrates, 10, false, 7000),
            AdaptDecision::Stay
        );
        assert_eq!(
            adapt_decision(360, &heights, &bitrates, 200, false, 7000),
            AdaptDecision::Upgrade
        );
        assert_eq!(
            adapt_decision(360, &heights, &bitrates, 200, false, 1000),
            AdaptDecision::Stay
        );
    }

    #[test]
    fn byte_ranges_match_media_store() {
        assert_eq!(parse_byte_range("", 1000), Ok(None));
        assert_eq!(parse_byte_range("bytes=0-99", 1000), Ok(Some((0, 99))));
        assert_eq!(parse_byte_range("bytes=900-", 1000), Ok(Some((900, 999))));
        assert_eq!(parse_byte_range("bytes=-100", 1000), Ok(Some((900, 999))));
        assert_eq!(parse_byte_range("bytes=0-99999", 1000), Ok(Some((0, 999))));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), Err(()));
        assert_eq!(parse_byte_range("bytes=50-10", 1000), Err(()));
    }
}
