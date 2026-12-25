//! Which player plays in which mpv core. A core whose player closed is kept as its window's spare, so the next player there
//! opens without waiting for a new core. It can't go to another window: it is drawn on that one's surface.
//!
//! The registry only hands cores out: it never calls mpv or the surface.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use std::collections::BTreeMap;

use super::owner::{is_spare, slot_of};

/// A player: its window and the page's number for it (see `owner`). An ID is used once per page load.
pub type PlayerId = u32;

/// Players open at the same time in all windows, at most.
pub const MAX_PLAYERS: usize = 8;

/// The open players and their cores (`C`: a shared handle to one), plus at most one spare core for each window.
pub struct Players<C> {
    playing: BTreeMap<PlayerId, C>,
    /// By slot.
    spares: BTreeMap<u32, C>,
}

impl<C> Players<C> {
    pub const fn new() -> Self {
        Self { playing: BTreeMap::new(), spares: BTreeMap::new() }
    }

    /// Keeps `core` for the next player of the window in `slot`. Handed back when that has a spare already: the caller
    /// destroys it.
    pub fn add_spare(&mut self, slot: u32, core: C) -> Option<C> {
        if self.spares.contains_key(&slot) {
            return Some(core);
        }
        self.spares.insert(slot, core);
        None
    }

    /// Closes player `id`. Its core becomes the spare; `Some` is a core too many, for the caller to destroy. An ID that
    /// is not open changes nothing.
    pub fn release(&mut self, id: PlayerId) -> Option<C> {
        let core = self.playing.remove(&id)?;
        self.add_spare(slot_of(id), core)
    }

    /// The open players, lowest ID first.
    #[cfg(test)]
    pub fn ids(&self) -> Vec<PlayerId> {
        self.playing.keys().copied().collect()
    }

    /// Forgets the players and the spare of the window in `slot`: their cores are going away.
    pub fn clear_window(&mut self, slot: u32) {
        self.playing.retain(|&id, _| slot_of(id) != slot);
        self.spares.remove(&slot);
    }
}

impl<C> Players<C> {
    /// Whether player `id` may have a core: it has one, or there is room for it.
    pub fn admit(&self, id: PlayerId) -> Result<(), String> {
        if is_spare(id) {
            return Err("0 is not a player ID".into());
        }
        if !self.playing.contains_key(&id) && self.playing.len() >= MAX_PLAYERS {
            return Err(format!("{MAX_PLAYERS} players are open already"));
        }
        Ok(())
    }
}

impl<C: Clone> Players<C> {
    /// The core of player `id`: the one it has, else the spare, else one from `create`.
    pub fn take(&mut self, id: PlayerId, create: impl FnOnce() -> Result<C, String>) -> Result<C, String> {
        self.admit(id)?;
        if let Some(core) = self.playing.get(&id) {
            return Ok(core.clone());
        }
        let core = match self.spares.remove(&slot_of(id)) {
            Some(core) => core,
            None => create()?,
        };
        self.playing.insert(id, core.clone());
        Ok(core)
    }

    pub fn get(&self, id: PlayerId) -> Option<C> {
        self.playing.get(&id).cloned()
    }
}

impl<C> Default for Players<C> {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::owner::{spare_of, Owners};

    #[test]
    fn a_released_core_is_kept_as_the_spare_and_reused() {
        let mut p = Players::default();
        assert_eq!(p.take(1, || Ok("a")), Ok("a"));
        assert_eq!(p.release(1), None); // became the spare
        assert_eq!(p.take(2, || panic!("must reuse the spare")), Ok("a"));
    }

    #[test]
    fn a_second_released_core_is_handed_back_to_be_destroyed() {
        let mut p = Players::default();
        p.take(1, || Ok("a")).unwrap();
        p.take(2, || Ok("b")).unwrap();
        assert_eq!(p.release(1), None);
        assert_eq!(p.release(2), Some("b"));
    }

    #[test]
    fn zero_and_more_than_the_limit_are_refused() {
        let mut p = Players::default();
        assert!(p.take(0, || Ok("x")).is_err());
        for id in 1..=MAX_PLAYERS as u32 {
            p.take(id, || Ok("x")).unwrap();
        }
        assert!(p.take(99, || Ok("x")).is_err());
        assert!(p.take(1, || panic!("already there")).is_ok());
    }

    #[test]
    fn who_may_open_is_known_before_a_core_is_made() {
        let mut p = Players::default();
        assert!(p.admit(0).is_err());
        for id in 1..=MAX_PLAYERS as u32 {
            assert!(p.admit(id).is_ok());
            p.take(id, || Ok("x")).unwrap();
        }
        assert!(p.admit(99).is_err());
        assert!(p.admit(1).is_ok(), "open already");
    }

    #[test]
    fn a_late_release_does_not_touch_the_player_that_has_the_core_now() {
        let mut p = Players::default();
        p.take(1, || Ok("a")).unwrap();
        p.release(1);
        p.take(2, || panic!("must reuse the spare")).unwrap();
        assert_eq!(p.release(1), None);
        assert_eq!((p.get(1), p.get(2)), (None, Some("a")));
        assert_eq!(p.ids(), [2]);
    }

    #[test]
    fn a_core_made_at_startup_goes_to_the_first_player() {
        let mut p = Players::default();
        assert_eq!(p.add_spare(0, "a"), None);
        assert!(p.ids().is_empty());
        assert_eq!(p.take(1, || panic!("must use the spare")), Ok("a"));
    }

    /// A core is drawn on the surface of the window it was made in.
    #[test]
    fn a_spare_core_stays_in_its_window() {
        let other = Owners::global(1, 1).unwrap();
        let mut p = Players::default();
        p.take(1, || Ok("main")).unwrap();
        assert_eq!(p.release(1), None);
        assert_eq!(p.take(other, || Ok("other")), Ok("other"), "not the main window's spare");
        assert_eq!(p.release(other), None, "each window keeps one");
        assert_eq!(p.take(2, || panic!("must reuse the spare")), Ok("main"));
    }

    #[test]
    fn a_closed_window_takes_its_players_and_spare_with_it() {
        let (first, second) = (Owners::global(1, 1).unwrap(), Owners::global(1, 2).unwrap());
        let mut p = Players::default();
        p.take(1, || Ok("main")).unwrap();
        p.take(first, || Ok("a")).unwrap();
        p.take(second, || Ok("b")).unwrap();
        p.release(first);
        p.clear_window(1);
        assert_eq!(p.ids(), [1]);
        assert_eq!(p.take(first, || Ok("new")), Ok("new"));
    }

    #[test]
    fn the_limit_counts_every_window_and_no_spare_is_a_player() {
        let mut p = Players::default();
        for page_id in 1..=4 {
            p.take(page_id, || Ok("x")).unwrap();
            p.take(Owners::global(1, page_id).unwrap(), || Ok("x")).unwrap();
        }
        assert!(p.admit(Owners::global(2, 1).unwrap()).is_err());
        assert!(Players::<&str>::default().admit(spare_of(1)).is_err());
    }

    #[test]
    fn a_core_that_cannot_be_made_leaves_no_player() {
        let mut p = Players::<&str>::default();
        assert_eq!(p.take(1, || Err("no GL".into())), Err("no GL".to_string()));
        assert!(p.ids().is_empty());
    }
}
