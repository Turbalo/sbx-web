//! A fixed exchange area per WebAssembly instance. The JS adapter copies every
//! outgoing frame before the next call. No host references are retained here.
use super::*;
use std::cell::RefCell;

struct Exchange {
    frames: Frames,
    values: [f64; FIELDS.len()],
}

thread_local! {
    static SHARED: RefCell<Exchange> = const { RefCell::new(Exchange {
        frames: [[0; 64]; 2],
        values: [f64::NAN; FIELDS.len()],
    }) };
}

#[unsafe(no_mangle)]
pub fn abi() -> u32 {
    1
}

#[unsafe(no_mangle)]
pub fn buffer() -> *mut Report {
    SHARED.with_borrow_mut(|s| s.frames.as_mut_ptr())
}

/// Returns the name length, or 0 at the end of the table.
#[unsafe(no_mangle)]
pub fn field(index: usize) -> usize {
    let Some(&(name, _)) = FIELDS.get(index) else {
        return 0;
    };
    SHARED.with_borrow_mut(|s| s.frames[0][..name.len()].copy_from_slice(name.as_bytes()));
    name.len()
}

#[unsafe(no_mangle)]
pub fn read_report(index: usize) -> usize {
    let Some(&(_, control)) = FIELDS.get(index) else {
        return 0;
    };
    SHARED.with_borrow_mut(|s| s.frames[0] = query(control));
    1
}

#[unsafe(no_mangle)]
pub fn write_reports(index: usize, value: f64) -> usize {
    let Some(&(_, control)) = FIELDS.get(index) else {
        return 0;
    };
    SHARED.with_borrow_mut(|s| write(control, value, &mut s.frames))
}

/// -2 means decoded values, -1 ACK, zero unknown, positive length firmware.
#[unsafe(no_mangle)]
pub fn parse() -> i32 {
    SHARED.with_borrow_mut(|s| match decode(&s.frames[0], &mut s.values) {
        Reply::Unknown => 0,
        Reply::Values => -2,
        Reply::Ack => -1,
        Reply::FirmwareText(len) => len as i32,
    })
}

#[unsafe(no_mangle)]
pub fn value(index: usize) -> f64 {
    SHARED.with_borrow(|s| s.values.get(index).copied().unwrap_or(f64::NAN))
}
