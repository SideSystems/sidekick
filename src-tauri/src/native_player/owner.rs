//! Whose a player is. Every page numbers its players from 1, so the backend's ID of one holds its window too: the window's
//! slot in the upper 8 bits, the page's ID in the lower 24. Commands turn the page's ID into the backend's (`own`), events
//! go to the window of their player with the page's ID.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use std::sync::{Mutex, MutexGuard};

use super::players::PlayerId;

/// The main window. Its slot is 0, so its players' IDs are the page's.
const MAIN: &str = "main";
const PAGE_BITS: u32 = 24;
const PAGE_MASK: u32 = (1 << PAGE_BITS) - 1;
const MAX_SLOT: u32 = u32::MAX >> PAGE_BITS;

/// The windows that have asked for players, each with a slot it keeps for the run.
#[derive(Default)]
pub struct Owners {
    /// Slot 1 and up; `MAIN` is not in it.
    others: Vec<String>,
}

impl Owners {
    /// The slot of window `label`; a new one when it has none yet.
    pub fn slot(&mut self, label: &str) -> u32 {
        self.known(label).unwrap_or_else(|| {
            self.others.push(label.to_owned());
            self.others.len() as u32
        })
    }

    /// The slot of window `label`, if it ever asked for one.
    pub fn known(&self, label: &str) -> Option<u32> {
        if label == MAIN {
            return Some(0);
        }
        self.others.iter().position(|other| other == label).map(|index| index as u32 + 1)
    }

    pub fn label(&self, slot: u32) -> Option<&str> {
        match slot {
            0 => Some(MAIN),
            _ => self.others.get(slot as usize - 1).map(String::as_str),
        }
    }

    /// The backend's ID of the page's player `page_id`; `None` for an ID that is no player's, or would be another window's.
    pub fn global(slot: u32, page_id: u32) -> Option<PlayerId> {
        ((1..=PAGE_MASK).contains(&page_id) && slot <= MAX_SLOT).then_some(slot << PAGE_BITS | page_id)
    }

    /// The slot of `id`'s window and the page's own ID for it.
    pub fn split(id: PlayerId) -> (u32, u32) {
        (slot_of(id), id & PAGE_MASK)
    }
}

/// The slot of `id`'s window.
pub fn slot_of(id: PlayerId) -> u32 {
    id >> PAGE_BITS
}

/// The spare core of the window in `slot`, where a player's ID is asked for: 0 is no page's player.
pub fn spare_of(slot: u32) -> PlayerId {
    slot << PAGE_BITS
}

pub fn is_spare(id: PlayerId) -> bool {
    id & PAGE_MASK == 0
}

/// Those of `ids` that belong to the window in `slot`.
pub fn ids_of(ids: &[PlayerId], slot: u32) -> Vec<PlayerId> {
    ids.iter().copied().filter(|&id| slot_of(id) == slot).collect()
}

static OWNERS: Mutex<Owners> = Mutex::new(Owners { others: Vec::new() });

pub fn owners() -> MutexGuard<'static, Owners> {
    OWNERS.lock().unwrap_or_else(|e| e.into_inner())
}

/// The backend's ID of player `page_id` of window `label`.
pub fn own(label: &str, page_id: u32) -> Result<PlayerId, String> {
    let slot = owners().slot(label);
    Owners::global(slot, page_id).ok_or_else(|| format!("{page_id} is not a player ID"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_page_id_in_two_windows_is_two_players() {
        let mut o = Owners::default();
        let (main, pip) = (o.slot("main"), o.slot("pip-xqc"));
        assert_eq!((main, o.slot("main")), (0, 0));
        let (a, b) = (Owners::global(main, 1).unwrap(), Owners::global(pip, 1).unwrap());
        assert_ne!(a, b);
        assert_eq!(a, 1); // the main window's IDs stay what they were
        assert_eq!(Owners::split(b), (pip, 1));
        assert_eq!(o.label(pip), Some("pip-xqc"));
    }

    #[test]
    fn a_window_keeps_its_slot_and_one_that_never_asked_has_none() {
        let mut o = Owners::default();
        let (a, b) = (o.slot("pip-a"), o.slot("pip-b"));
        assert_ne!(a, b);
        assert_eq!((o.slot("pip-a"), o.known("pip-b"), o.known("clip"), o.label(9)), (a, Some(b), None, None));
        assert_eq!((o.known("main"), o.label(0)), (Some(0), Some("main")));
    }

    #[test]
    fn ids_that_would_reach_into_another_window_are_refused() {
        assert_eq!(Owners::global(1, 0), None);
        assert_eq!(Owners::global(1, 0x0100_0000), None);
        assert_eq!(Owners::global(0x100, 1), None);
        assert_eq!(Owners::global(255, 0xFF_FFFF), Some(u32::MAX));
    }

    /// Each window keeps a spare core of its own, on its own surface.
    #[test]
    fn a_windows_spare_is_its_and_no_player() {
        for slot in [0, 1, 255] {
            assert_eq!(Owners::split(spare_of(slot)), (slot, 0));
            assert!(is_spare(spare_of(slot)) && !is_spare(Owners::global(slot, 1).unwrap()));
        }
        assert_eq!(spare_of(0), 0, "never a player's ID in the main window");
    }

    #[test]
    fn closing_a_windows_players_leaves_the_others() {
        let id = |slot, page| Owners::global(slot, page).unwrap();
        let ids = [id(0, 1), id(0, 2), id(1, 1), id(2, 1)];
        assert_eq!(ids_of(&ids, 0), [1, 2]);
        assert_eq!(ids_of(&ids, 1), [id(1, 1)]);
        assert!(ids_of(&ids, 7).is_empty());
    }
}
