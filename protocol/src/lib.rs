//! Sound BlasterX G6 vendor HID codec. No device access, timers or USB Audio requests.
//! The WebHID report ID (zero) is separate from the 64-byte frames in this module.
#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

type Report = [u8; 64];
type Frames = [Report; 2];

#[derive(Clone, Copy, PartialEq)]
enum Scale {
    Switch,
    Percent,
    NoisePercent,
    Gain,
    SmartMode,
    Decoder,
    Voice(u8),
}

#[derive(Clone, Copy)]
enum Control {
    Firmware,
    Output,
    Flag(u8),
    Master(u8),
    Dsp(u8, u8, Scale),
    MicBoost,
    Filter,
    Lighting,
    Ring,
    Color,
}

use Control::*;
use Scale::*;

// One table defines both directions. No caller-supplied register, flag or opcode.
const FIELDS: &[(&str, Control)] = &[
    ("firmware", Firmware),
    ("output", Output),
    ("direct", Flag(0x05)),
    ("spdifDirect", Flag(0x0d)),
    ("virtualization", Flag(0x0a)),
    ("sbx", Master(1)),
    ("scout", Master(2)),
    ("surround", Dsp(0x96, 0x00, Switch)),
    ("surroundLevel", Dsp(0x96, 0x01, Percent)),
    ("crystalizer", Dsp(0x96, 0x07, Switch)),
    ("crystalizerLevel", Dsp(0x96, 0x08, Percent)),
    ("bass", Dsp(0x96, 0x18, Switch)),
    ("bassLevel", Dsp(0x96, 0x19, Percent)),
    ("smartVolume", Dsp(0x96, 0x04, Switch)),
    ("smartVolumeLevel", Dsp(0x96, 0x05, Percent)),
    ("smartVolumeMode", Dsp(0x96, 0x06, SmartMode)),
    ("dialog", Dsp(0x96, 0x02, Switch)),
    ("dialogLevel", Dsp(0x96, 0x03, Percent)),
    ("eq", Dsp(0x96, 0x09, Switch)),
    ("preamp", Dsp(0x96, 0x0a, Gain)),
    ("eq31", Dsp(0x96, 0x0b, Gain)),
    ("eq62", Dsp(0x96, 0x0c, Gain)),
    ("eq125", Dsp(0x96, 0x0d, Gain)),
    ("eq250", Dsp(0x96, 0x0e, Gain)),
    ("eq500", Dsp(0x96, 0x0f, Gain)),
    ("eq1000", Dsp(0x96, 0x10, Gain)),
    ("eq2000", Dsp(0x96, 0x11, Gain)),
    ("eq4000", Dsp(0x96, 0x12, Gain)),
    ("eq8000", Dsp(0x96, 0x13, Gain)),
    ("eq16000", Dsp(0x96, 0x14, Gain)),
    ("micBoost", MicBoost),
    ("noiseReduction", Dsp(0x95, 0x04, Switch)),
    ("noiseReductionLevel", Dsp(0x95, 0x05, NoisePercent)),
    ("micEq", Dsp(0x95, 0x13, Switch)),
    ("micSmartVolume", Dsp(0x95, 0x2c, Switch)),
    ("echoCancellation", Dsp(0x95, 0x00, Switch)),
    ("voiceMorph", Dsp(0x95, 0x0a, Switch)),
    ("decoder", Dsp(0x97, 0x02, Decoder)),
    ("filter", Filter),
    ("lighting", Lighting),
    ("ring", Ring),
    ("color", Color),
    ("micBand1", Dsp(0x95, 0x14, Gain)),
    ("micBand2", Dsp(0x95, 0x15, Gain)),
    ("micBand3", Dsp(0x95, 0x16, Gain)),
    ("micBand4", Dsp(0x95, 0x17, Gain)),
    ("micBand5", Dsp(0x95, 0x18, Gain)),
    ("micBand6", Dsp(0x95, 0x19, Gain)),
    ("micBand7", Dsp(0x95, 0x1a, Gain)),
    ("micBand8", Dsp(0x95, 0x1b, Gain)),
    ("voiceParam1", Dsp(0x95, 0x0b, Voice(1))),
    ("voiceParam2", Dsp(0x95, 0x0c, Voice(2))),
    ("voiceParam3", Dsp(0x95, 0x0d, Voice(3))),
    ("voiceParam4", Dsp(0x95, 0x0e, Voice(4))),
    ("voiceParam5", Dsp(0x95, 0x0f, Voice(5))),
    ("voiceParam6", Dsp(0x95, 0x10, Voice(6))),
    ("voiceParam7", Dsp(0x95, 0x11, Voice(7))),
    ("voiceParam8", Dsp(0x95, 0x12, Voice(8))),
];

fn frame(cmd: u8, payload: &[u8]) -> Report {
    let mut bytes = [0; 64];
    bytes[..3].copy_from_slice(&[0x5a, cmd, payload.len() as u8]);
    bytes[3..3 + payload.len()].copy_from_slice(payload);
    bytes
}

fn query(control: Control) -> Report {
    match control {
        Firmware => frame(0x07, &[2]),
        Output => frame(0x2c, &[1]),
        Flag(_) | Ring => frame(0x39, &[1]),
        Master(_) => frame(0x26, &[8, 0xff, 0xff]),
        Dsp(bank, id, _) => frame(0x11, &[1, bank, id]),
        MicBoost => frame(0x3c, &[1, 0]),
        Filter => frame(0x6c, &[1]),
        Lighting => frame(0x3a, &[7]),
        Color => frame(0x3a, &[0x0b, 1, 0, 1, 1, 1]),
    }
}

impl Scale {
    fn factor(self) -> f64 {
        match self {
            Percent => 100.0,
            NoisePercent => 200.0,
            _ => 1.0,
        }
    }

    fn valid(self, value: f64) -> bool {
        match self {
            Switch => matches!(value, 0.0 | 1.0),
            Percent | NoisePercent => (0.0..=100.0).contains(&value),
            Gain => (-12.0..=12.0).contains(&value),
            SmartMode => matches!(value, 0.0 | 1.0 | 2.0),
            Decoder => matches!(value, 1.0 | 2.0 | 3.0),
            Voice(1) => (200.0..=800.0).contains(&value),
            Voice(2) => (800.0..=1800.0).contains(&value),
            Voice(3) => (1600.0..=2750.0).contains(&value),
            Voice(4) => (0.25..=4.0).contains(&value),
            Voice(5) => (0.5..=2.0).contains(&value),
            Voice(6) => (-1.0..=5.0).contains(&value),
            Voice(7) => (0.0..=f64::from(0.2f32)).contains(&value),
            Voice(8) => (0.0..=f64::from(0.4f32)).contains(&value),
            Voice(_) => false,
        }
    }
}

// Returns only the mutation frames. A separate query must confirm the change.
fn write(control: Control, value: f64, frames: &mut Frames) -> usize {
    if !value.is_finite()
        || (!matches!(control, Dsp(_, _, Gain | Voice(_))) && value.fract() != 0.0)
    {
        return 0;
    }
    let n = value as u8;
    frames[0] = match control {
        Output if matches!(value, 2.0 | 4.0) => frame(0x2c, &[0, n, 0, 0, 0]),
        Flag(bit) if Switch.valid(value) => frame(0x39, &[0, bit, n]),
        Master(bit) if Switch.valid(value) => frame(0x26, &[7, bit, 0, n, 0]),
        Dsp(bank, id, scale) if scale.valid(value) => {
            let mut data = frame(0x12, &[1, bank, id, 0, 0, 0, 0]);
            data[6..10].copy_from_slice(&((value / scale.factor()) as f32).to_le_bytes());
            data
        }
        MicBoost if matches!(value, 0.0 | 10.0 | 20.0 | 30.0) => frame(0x3c, &[0, 0, 2, n]),
        // NOS (3) may appear during enumeration but its write was not captured.
        Filter if matches!(value, 1.0 | 2.0 | 4.0 | 5.0) => frame(0x6c, &[0, n, 0]),
        Lighting if Switch.valid(value) => frame(0x3a, &[6, n]),
        Ring if Switch.valid(value) => frame(0x39, &[0, 0x0e, 1 - n]),
        Color if (0.0..=16_777_215.0).contains(&value) => {
            let [b, g, r, _] = (value as u32).to_le_bytes();
            frames[0] = frame(0x3a, &[4, 0, 3, 1, 0, 1]);
            frames[1] = frame(0x3a, &[10, 0, 3, 1, 1, 0xff, b, g, r]);
            return 2;
        }
        _ => return 0,
    };
    1
}

// Decode a single field. Several DSP values can be packed into one interrupt.
fn decode_value(control: Control, command: u8, data: &[u8]) -> Option<f64> {
    let byte = match (control, command, data) {
        (Output, 0x2c, [1, code @ (2 | 4), _, _, _]) => *code,
        (Flag(bit), 0x39, [1, a, b, c, d]) => {
            let mask = u32::from_le_bytes([*a, *b, *c, *d]);
            ((mask >> bit) & 1) as u8
        }
        (Master(bit), 0x26, [8, 0xff, 0xff, mask, ..]) if data.len() == 11 => {
            u8::from(*mask & bit != 0)
        }
        (Dsp(bank, id, scale), 0x11, [count, 0, entries @ ..])
            if entries.len() == usize::from(*count) * 6 =>
        {
            // A single push can carry several updates to the same address.
            // Validate the final sample only, even if an earlier one was valid.
            let item = entries.chunks_exact(6).rfind(|e| e[..2] == [bank, id])?;
            let raw = f32::from_le_bytes(item[2..].try_into().ok()?);
            let value = f64::from(raw) * scale.factor();
            if !scale.valid(value) {
                return None;
            }
            // Voice presets match the exact f32 bit patterns from the device.
            if matches!(scale, Voice(_)) {
                return Some(value);
            }
            // Hide f32 representation noise, retain fractional preset gains.
            return Some((value * 10_000.0).round() / 10_000.0);
        }
        (MicBoost, 0x3c, [1, 0, 2, v @ (0 | 10 | 20 | 30)]) => *v,
        (Filter, 0x6c, [1, v @ 1..=5, _]) => *v,
        (Lighting, 0x3a, [7, v @ 0..=1]) => *v,
        // Bit 14 means ring OFF. A 0x3a/0x10 reply can disagree with the flag.
        (Ring, 0x39, [1, _, b, _, _]) => u8::from(b & 0x40 == 0),
        (Color, 0x3a, [11, 1, 0, 1, 1, _, b, g, r]) => {
            return Some(f64::from(u32::from_le_bytes([*b, *g, *r, 0])));
        }
        _ => return None,
    };
    Some(f64::from(byte))
}

#[derive(Debug, PartialEq)]
enum Reply {
    Unknown,
    Ack,
    FirmwareText(usize),
    Values,
}

fn decode(bytes: &Report, values: &mut [f64; FIELDS.len()]) -> Reply {
    values.fill(f64::NAN);
    let len = bytes[2] as usize;
    if bytes[0] != 0x5a || len == 0 || len > 61 {
        return Reply::Unknown;
    }
    let data = &bytes[3..3 + len];
    match bytes[1] {
        0x02 if len == 10 => Reply::Ack,
        0x07 => {
            let end = data.iter().position(|&b| b == 0).unwrap_or(len);
            if end > 0
                && data[..end].iter().all(|b| (32..=126).contains(b))
                && data[end..].iter().all(|&b| b == 0)
            {
                Reply::FirmwareText(end)
            } else {
                Reply::Unknown
            }
        }
        cmd => {
            let mut reply = Reply::Unknown;
            for (index, &(_, control)) in FIELDS.iter().enumerate() {
                if let Some(value) = decode_value(control, cmd, data) {
                    values[index] = value;
                    reply = Reply::Values;
                }
            }
            reply
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm;
