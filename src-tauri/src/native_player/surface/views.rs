//! Which players have a place on the page, which of them have a screen, and the order they are stacked in. `S` is the
//! screen: what draws a player (`state::Screen`).

use std::collections::{BTreeMap, BTreeSet};

use super::rect::{surface_visible, CssRect, Fit};
use crate::native_player::owner::{is_spare, slot_of};
use crate::native_player::players::PlayerId;

/// The order to stack `views` (`CssRect::z`, in the order they opened) in, bottom first.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn stacking(views: &[(PlayerId, u8)]) -> Vec<PlayerId> {
    let mut views = views.to_vec();
    views.sort_by_key(|&(_, z)| z);
    views.into_iter().map(|(player, _)| player).collect()
}

/// One player's place on the page. The page sends its rect and fit before it opens it.
#[derive(Debug)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(super) struct View<S> {
    pub(super) rect: CssRect,
    /// The playing video's width / height, `None` while unknown.
    pub(super) aspect: Option<f64>,
    pub(super) fit: Fit,
    /// Counts up with every open.
    pub(super) opened: u64,
    /// `None` until the player opens: black waits there for the picture.
    pub(super) screen: Option<S>,
}

/// The players' views, and the screen (`S`) kept for the next one.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(super) struct Views<S> {
    pub(super) views: BTreeMap<PlayerId, View<S>>,
    pub(super) spare: Option<S>,
    /// Players that closed: what still arrives for them must not bring their view back.
    pub(super) closed: BTreeSet<PlayerId>,
    pub(super) opens: u64,
}

impl<S> Default for View<S> {
    fn default() -> Self {
        View { rect: CssRect::default(), aspect: None, fit: Fit::default(), opened: 0, screen: None }
    }
}

impl<S> Default for Views<S> {
    fn default() -> Self {
        Views { views: BTreeMap::new(), spare: None, closed: BTreeSet::new(), opens: 0 }
    }
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl<S> Views<S> {
    /// The view of `player`, made if it has none yet; `None` when it has closed.
    pub(super) fn entry(&mut self, player: PlayerId) -> Option<&mut View<S>> {
        if is_spare(player) || self.closed.contains(&player) {
            return None;
        }
        Some(self.views.entry(player).or_default())
    }

    /// `player` opens: it gets the spare screen.
    pub(super) fn open(&mut self, player: PlayerId) {
        self.closed.remove(&player);
        self.opens += 1;
        let view = self.views.entry(player).or_default();
        view.opened = self.opens;
        view.screen = self.spare.take();
    }

    /// Takes `player`'s screen away: it becomes the spare (`keep`), or is handed back. Either way `Some` is a screen too many,
    /// for the caller to free. The view waits, until `forget`.
    pub(super) fn close(&mut self, player: PlayerId, keep: bool) -> Option<S> {
        let screen = self.views.get_mut(&player)?.screen.take()?;
        if keep {
            self.spare.replace(screen)
        } else {
            Some(screen)
        }
    }

    /// `player` is gone for good.
    pub(super) fn forget(&mut self, player: PlayerId) {
        self.views.remove(&player);
        self.closed.insert(player);
    }

    /// Every player of the window in `slot` is gone, and its IDs start over.
    pub(super) fn forget_window(&mut self, slot: u32) {
        self.views.retain(|&player, _| slot_of(player) != slot);
        self.closed.retain(|&player| slot_of(player) != slot);
    }

    /// The open players, bottom first.
    pub(super) fn stacking(&self) -> Vec<PlayerId> {
        let mut open: Vec<_> = self.views.iter().filter(|(_, view)| view.screen.is_some()).collect();
        open.sort_by_key(|(_, view)| view.opened);
        stacking(&open.iter().map(|(&player, view)| (player, view.rect.z)).collect::<Vec<_>>())
    }

    pub(super) fn any_visible(&self) -> bool {
        self.views.values().any(|view| surface_visible(&view.rect))
    }

    /// The screen `is` picks, a player's or the spare, and its player's rect (hidden for the spare).
    pub(super) fn find(&mut self, is: impl Fn(&S) -> bool) -> Option<(CssRect, &mut S)> {
        let playing = self.views.values_mut().filter_map(|view| Some((view.rect, view.screen.as_mut()?)));
        let spare = self.spare.as_mut().map(|screen| (CssRect::default(), screen));
        playing.chain(spare).find(|(_, screen)| is(screen))
    }

    /// Takes every screen, the spare too.
    pub(super) fn take_screens(&mut self) -> Vec<S> {
        let playing = self.views.values_mut().filter_map(|view| view.screen.take());
        playing.chain(self.spare.take()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::owner::Owners;

    fn rect(x: f64, y: f64, w: f64, h: f64, visible: bool) -> CssRect {
        CssRect {
            x,
            y,
            w,
            h,
            radius: 12.0,
            visible,
            clip: None,
            z: 0,
        }
    }

    #[test]
    fn floating_players_are_above_the_page_in_opening_order() {
        assert_eq!(stacking(&[(5, 1), (7, 0), (9, 1), (2, 0)]), [7, 2, 5, 9]);
    }

    /// Opens `player` with a new screen, as the surface does: made as the spare, then handed over.
    fn open(v: &mut Views<&'static str>, player: PlayerId, screen: &'static str) {
        assert!(v.spare.is_none());
        v.spare = Some(screen);
        v.open(player);
        assert!(v.spare.is_none());
    }

    #[test]
    fn a_late_rect_makes_no_view() {
        let shown = rect(0.0, 0.0, 640.0, 360.0, true);
        let mut v = Views::default();
        open(&mut v, 1, "a");
        v.entry(1).unwrap().rect = shown;
        assert!(v.any_visible());
        assert_eq!(v.close(1, true), None);
        v.forget(1);
        assert!(v.entry(1).is_none(), "the player closed");
        assert!(v.views.is_empty() && !v.any_visible());
        // One that closed before it ever opened, and what is no player.
        v.entry(2).unwrap().rect = shown;
        v.forget(2);
        assert!(v.entry(2).is_none() && v.entry(0).is_none());
        // A new page numbers its players from 1 again.
        v.forget_window(0);
        assert!(v.entry(1).is_some());
    }

    #[test]
    fn a_windows_new_page_leaves_the_other_windows_players() {
        let other = Owners::global(1, 1).unwrap();
        let mut v = Views::default();
        open(&mut v, 1, "a");
        open(&mut v, other, "b");
        v.forget(3);
        v.forget_window(0);
        assert_eq!(v.stacking(), [other]);
        assert!(v.entry(3).is_some());
        v.forget(other);
        v.forget_window(0);
        assert!(v.entry(other).is_none(), "still closed");
    }

    #[test]
    fn a_player_placed_before_it_opens_waits_without_a_screen() {
        let mut v = Views::default();
        let waiting = v.entry(2).unwrap();
        waiting.rect = rect(0.0, 0.0, 640.0, 360.0, true);
        waiting.fit = Fit::Zoom;
        assert!(v.any_visible(), "black waits there for the picture");
        assert!(v.stacking().is_empty());
        open(&mut v, 2, "a");
        let view = &v.views[&2];
        assert_eq!((view.screen, view.fit, view.rect.w), (Some("a"), Fit::Zoom, 640.0));
        assert_eq!(v.stacking(), [2]);
    }

    #[test]
    fn a_closed_players_screen_is_kept_once() {
        let mut v = Views::default();
        open(&mut v, 1, "a");
        open(&mut v, 2, "b");
        assert_eq!(v.close(1, true), None);
        assert_eq!(v.close(2, false), Some("b"), "one too many: to be freed");
        assert_eq!(v.spare, Some("a"));
        v.open(3);
        assert_eq!((v.views[&3].screen, v.spare), (Some("a"), None));
        // A spare whose core could not be made is replaced, and must be freed too.
        v.spare = Some("broken");
        assert_eq!(v.close(3, true), Some("broken"));
        assert_eq!(v.take_screens(), ["a"]);
    }

    #[test]
    fn views_stack_by_z_then_by_when_they_opened() {
        let mut v = Views::default();
        for (player, screen) in [(4, "a"), (3, "b"), (6, "c")] {
            open(&mut v, player, screen);
        }
        assert_eq!(v.stacking(), [4, 3, 6]);
        v.entry(4).unwrap().rect.z = 1;
        assert_eq!(v.stacking(), [3, 6, 4]);
        v.entry(4).unwrap().rect.z = 0;
        assert_eq!(v.stacking(), [4, 3, 6]);
    }
}
