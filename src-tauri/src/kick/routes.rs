//! The allowlist: which routes of which host may be called, how, and with what.

use serde_json::Value;

use super::bodies::*;
use super::request::{Api, AuthMode, HttpMethod, KickRequest};
use super::text::*;
use crate::error::{AppError, AppResult};

pub(super) const WEB_CHANNEL_PREFIX: &str = "/api/v2/channels/";
pub(super) const WEB_APP_CHAT_PREFIX: &str = "/api/v1/chat/";
pub(super) const WEB_APP_FEATURED_PATH: &str = "/api/v1/livestreams/featured";
pub(super) const WEB_APP_LIVESTREAMS_PATH: &str = "/api/v1/livestreams";
pub(super) const WEB_APP_LEVEL_PATH: &str = "/api/v1/gamification/user/level";
pub(super) const SEARCH_PATH: &str = "/api/v1/search";
pub(super) const MAX_QUERY_PAIRS: usize = 120;
pub(super) const MAX_QUERY_VALUE_LEN: usize = 200;

/// The website API routes this app may call. Everything else is refused.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum WebRoute {
    /// GET /api/v2/channels/{slug} — public channel data (chatroom id, stream URL).
    Channel,
    /// GET /api/v2/channels/followed — the signed-in user's follows.
    Followed,
    /// POST/DELETE /api/v2/channels/{slug}/follow — follow or unfollow.
    Follow,
    /// PUT /api/v2/user/channels/{slug}/notifications — the bell of a followed channel: {"enabled": bool}.
    ChannelNotifications,
    /// GET /api/v2/channels/{slug}/links — the channel's panels (About section).
    Links,
    /// GET /api/v2/channels/{slug}/videos — recent past broadcasts (VODs).
    Videos,
    /// GET /api/v2/channels/{slug}/goals — the streamer's goals (followers, subscriptions, KICKs) with their progress.
    Goals,
    /// GET /api/v2/channels/{slug}/clips?sort=&time=&cursor= — clips, paged.
    Clips,
    /// GET /api/v2/clips/{id} — one clip (a clip link posted in chat).
    Clip,
    /// GET /api/v2/clips?sort=&time=&cursor= — the most viewed clips of all of Kick (the reels' world feed), paged.
    TopClips,
    /// GET /api/v2/categories/{slug}/clips?sort=&time=&cursor= — the most viewed clips of one category, paged.
    CategoryClips,
    /// GET /emotes/{slug} — emote sets for the picker. Sent with the website
    /// session when there is one: it adds the viewer's other sub sets and collectibles.
    Emotes,
    /// GET /api/v2/channels/{slug}/me — the viewer's subscription and roles in a channel.
    ChannelMe,
    /// GET /api/v2/channels/{slug}/users/{username} — a chatter's card (badges, follow and sub age).
    /// Sent with the website session when there is one: it adds their ban or timeout.
    ChannelUser,
    /// GET /api/v2/channels/{channel id}/users/{user id}/messages?cursor= — everything one chatter wrote in a channel, paged
    /// (what kick.com shows a moderator, who needs the website session for it).
    ChannelUserMessages,
    /// GET /api/v1/subcategories?limit=&page= — categories by viewers, paged.
    Subcategories,
    /// GET /api/v1/subcategories/{slug} — one category (banner, viewers, followers). Sent with
    /// the website session when there is one: it adds whether the viewer follows it.
    Subcategory,
    /// POST /api/v1/subcategories/{slug}/toggle-follow — follow or unfollow a category.
    CategoryFollow,
    /// GET /api/v2/user/subscriptions — the signed-in user's channel subscriptions.
    Subscriptions,
    /// GET /api/v2/channels/{slug}/leaderboards — top sub gifters (week, month, all time).
    Leaderboards,
    /// GET /api/v2/channels/{slug}/chatroom — the live chat rules (slow, followers, subscribers); the copy inside the channel is stale.
    ChatRules,
    /// GET /api/v2/channels/{slug}/points — the signed-in viewer's channel points.
    Points,
    /// GET /api/v2/channels/{slug}/rewards?is_enabled=true — the channel-points rewards on offer.
    Rewards,
    /// POST /api/v2/channels/{slug}/rewards/{id}/redeem — spend points on a reward.
    RedeemReward,
    /// GET /api/v2/channels/{slug}/polls — the channel's current poll. Sent with the website
    /// session when there is one: it adds whether (and how) the viewer voted.
    Poll,
    /// POST /api/v2/channels/{slug}/polls/vote — vote on the current poll: {"id": option id}.
    PollVote,
    /// GET /api/v2/channels/{slug}/predictions/latest — the channel's latest prediction. Sent
    /// with the website session when there is one: it adds the viewer's own bet.
    Prediction,
    /// POST /api/v2/channels/{slug}/predictions/vote — bet points: {"outcome_id": …, "amount": …}.
    PredictionBet,
    /// DELETE /api/v2/chatrooms/{chatroom id}/messages/{id} — a moderator deletes a message.
    ModDeleteMessage,
    /// POST /api/v2/chatrooms/{chatroom id}/celebrations/{id}/action — the viewer shares (consume, with a message), puts off
    /// (defer) or dismisses their own sub anniversary.
    CelebrationAction,
    /// POST /api/v2/channels/{slug}/chat-commands — only {"command": "clear"}.
    ModClear,
    /// POST /api/v2/channels/{slug}/chat-commands — {"command": "host", "parameter": username}: raid another channel.
    ModHost,
    /// GET /api/internal/v1/chatrooms/{id}/events — what the moderators did lately (bans, timeouts, chat modes, banned words, …).
    ModEvents,
    /// GET /api/internal/v1/channels/{slug}/events — what happened on the channel lately (follows, subs, gifts, raids, rewards).
    ChannelEvents,
    /// GET /api/internal/v1/user/moderators — the channels the signed-in account moderates.
    ModeratedChannels,
    /// GET /api/internal/v1/channels/{slug}/community/moderators — who moderates the channel (kick.com's community page).
    ChannelModerators,
    /// GET /api/internal/v1/channels/{slug}/stats?start=YYYY-MM-DD&end=YYYY-MM-DD — subs, renewals and gifted subs per day (broadcaster only).
    ChannelStats,
    /// GET /api/v2/channels/{slug}/subscribers/last — active and cancelled subs, and the latest subscriber (broadcaster only).
    SubscriberCounts,
    /// GET /api/v2/channels/{slug}/stream-info — the title, category (with its banner), language and tags of the stream, live or not.
    StreamInfoRead,
    /// GET /api/v2/channels/{slug}/bans — who is banned or timed out (moderators only).
    ModBans,
    /// POST /api/v2/channels/{slug}/bans — ban or time out by name, as kick.com's own moderators do:
    /// {"banned_username", "permanent": true} or {"banned_username", "permanent": false, "duration": minutes},
    /// with an optional "reason".
    ModBan,
    /// DELETE /api/v2/channels/{slug}/bans/{username} — lift a ban or end a timeout (what kick.com's own
    /// moderators use; the fallback when the public API refuses).
    ModUnban,
    /// POST /api/v2/channels/{slug}/pinned-message — pin a chat message: {"message": {…}, "duration": seconds}.
    ModPin,
    /// DELETE /api/v2/channels/{slug}/pinned-message — take the pinned message down.
    ModUnpin,
    /// GET /api/v2/channels/{slug}/redemptions — the channel-points redemptions waiting for a moderator.
    ModRedemptions,
    /// POST /api/v2/channels/{slug}/redemptions/accept — mark redemptions done: {"redemption_ids": […]}.
    ModRedemptionsAccept,
    /// POST /api/v2/channels/{slug}/redemptions/reject — refuse redemptions, which gives the viewers their points back: {"redemption_ids": […]}.
    ModRedemptionsReject,
    /// GET /api/v2/channels/{slug}/info — the channel with its live stream's `vod_id` (what clipping a live stream needs).
    ChannelInfo,
    /// POST /api/internal/v1/livestreams/{slug}/clips — Kick saves the last minutes of a live stream as a
    /// temporary clip to trim: {"duration": seconds} → {id, source_duration, …}.
    ClipInitiate,
    /// POST /api/internal/v1/livestreams/{slug}/clips/{id}/finalize — publish the trimmed clip:
    /// {"duration", "start_time", "title"}.
    ClipFinalize,
    /// POST /api/v2/messages/send/{chatroom id} — send a chat message the way kick.com does, with the website
    /// session. The fallback when the public chat API refuses (it answers 403 to some accounts kick.com lets write).
    ChatSend,
    /// GET /api/v2/silenced-users — the accounts this user muted ({"data": [{"id", "username"}]}). Account wide,
    /// shared with kick.com; kick.com hides their messages in the viewer's own chat.
    SilencedList,
    /// POST /api/v2/silenced-users — mute an account: {"user_id"}.
    SilencedAdd,
    /// DELETE /api/v2/silenced-users/{user id} — unmute it.
    SilencedRemove,
    /// GET /api/v2/channels/{channel id}/users/{user id}/identity — the viewer's chat identity in a channel: the badges they can
    /// show and their name colour.
    ChatIdentity,
    /// PUT the same path — save which badges to show and the colour: {"badges": [types], "badges_v2": [{"name"}], "color"}.
    ChatIdentitySave,
    /// PATCH /api/v2/channels/{slug}/stream-info — change the stream's category: {"category_id"}. Only while it is live.
    StreamCategory,
    /// PATCH /api/v2/channels/{slug}/stream-info — change the live stream's title: {"stream_title"}.
    StreamTitle,
    /// PUT /api/internal/v1/channels/{slug}/chatroom/settings — a moderator turns a chat mode on or off, the way kick.com's chat
    /// commands do: {"slow_mode": {"enabled", "duration_seconds"?}}, "emotes_only_mode", "followers_only_mode" or "subscribers_only_mode".
    ChatroomSettings,
    /// POST /api/v2/channels/{slug}/polls — a moderator starts a poll.
    PollCreate,
    /// DELETE /api/v2/channels/{slug}/polls — a moderator ends the current poll.
    PollEnd,
    /// POST /api/v2/channels/{slug}/predictions — a moderator starts a prediction.
    PredictionCreate,
    /// PATCH /api/v2/channels/{slug}/predictions/{id} — lock, resolve or cancel it.
    PredictionUpdate,
}

pub(super) const WEB_SUBCATEGORIES_PATH: &str = "/api/v1/subcategories";
pub(super) const WEB_EMOTES_PREFIX: &str = "/emotes/";
pub(super) const WEB_CLIP_PREFIX: &str = "/api/v2/clips/";

/** Clip listing parameters: known sort/time values and Kick's opaque cursor. */
pub(super) fn clip_query_ok(query: &[(String, String)]) -> bool {
    query.len() <= 3
        && query.iter().all(|(k, v)| match k.as_str() {
            "sort" => matches!(v.as_str(), "view" | "date"),
            "time" => matches!(v.as_str(), "day" | "week" | "month" | "all"),
            "cursor" => {
                !v.is_empty() && v.len() <= 200 && v.chars().all(|c| c.is_ascii_alphanumeric() || "{}\":,_-".contains(c))
            }
            _ => false,
        })
}

pub(super) fn web_route(request: &KickRequest) -> Option<WebRoute> {
    let no_body = request.body.is_none();
    let user = request.auth == AuthMode::User;
    if let Some(slug) = request.path.strip_prefix(WEB_EMOTES_PREFIX) {
        let ok = matches!(request.method, HttpMethod::Get) && is_slug(slug) && !user && no_body && request.query.is_empty();
        return ok.then_some(WebRoute::Emotes);
    }
    if let Some(room) = request.path.strip_prefix("/api/v2/messages/send/") {
        let ok = matches!(request.method, HttpMethod::Post)
            && user
            && request.query.is_empty()
            && digits(room, 12)
            && chat_send_body_ok(request.body.as_ref());
        return ok.then_some(WebRoute::ChatSend);
    }
    if request.path == "/api/v2/silenced-users" && user && request.query.is_empty() {
        return match request.method {
            HttpMethod::Get => no_body.then_some(WebRoute::SilencedList),
            HttpMethod::Post => silenced_add_body_ok(request.body.as_ref()).then_some(WebRoute::SilencedAdd),
            _ => None,
        };
    }
    if let Some(id) = request.path.strip_prefix("/api/v2/silenced-users/") {
        let ok = matches!(request.method, HttpMethod::Delete) && user && no_body && request.query.is_empty() && digits(id, 12);
        return ok.then_some(WebRoute::SilencedRemove);
    }
    // The channels this account moderates: GET /api/internal/v1/user/moderators.
    if request.path == "/api/internal/v1/user/moderators" {
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty();
        return ok.then_some(WebRoute::ModeratedChannels);
    }
    // Who moderates a channel; only read, adding and removing stays on kick.com.
    if let Some(slug) = request.path.strip_prefix("/api/internal/v1/channels/").and_then(|r| r.strip_suffix("/community/moderators")) {
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty() && is_slug(slug);
        return ok.then_some(WebRoute::ChannelModerators);
    }
    // The broadcaster's sub stats per day, and their sub counts.
    if let Some(slug) = request.path.strip_prefix("/api/internal/v1/channels/").and_then(|r| r.strip_suffix("/stats")) {
        let query_ok = request.query.len() == 2
            && request.query.iter().all(|(k, v)| matches!(k.as_str(), "start" | "end") && is_day(v));
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && is_slug(slug) && query_ok;
        return ok.then_some(WebRoute::ChannelStats);
    }
    if let Some(slug) = request.path.strip_prefix("/api/v2/channels/").and_then(|r| r.strip_suffix("/subscribers/last")) {
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty() && is_slug(slug);
        return ok.then_some(WebRoute::SubscriberCounts);
    }
    // The channel's activity feed (follows, subs, gifts, raids, rewards): GET /api/internal/v1/channels/{slug}/events.
    if let Some(slug) = request.path.strip_prefix("/api/internal/v1/channels/").and_then(|r| r.strip_suffix("/events")) {
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty() && is_slug(slug);
        return ok.then_some(WebRoute::ChannelEvents);
    }
    if let Some(slug) = request.path.strip_prefix("/api/internal/v1/channels/").and_then(|r| r.strip_suffix("/chatroom/settings")) {
        let ok = matches!(request.method, HttpMethod::Put)
            && user
            && request.query.is_empty()
            && is_slug(slug)
            && chatroom_settings_body_ok(request.body.as_ref());
        return ok.then_some(WebRoute::ChatroomSettings);
    }
    if let Some(rest) = request.path.strip_prefix("/api/internal/v1/livestreams/") {
        let post_user = matches!(request.method, HttpMethod::Post) && user && request.query.is_empty();
        return match rest.split_once('/') {
            Some((slug, "clips")) => {
                (post_user && is_slug(slug) && clip_initiate_body_ok(request.body.as_ref())).then_some(WebRoute::ClipInitiate)
            }
            Some((slug, rest)) => {
                let id = rest.strip_prefix("clips/").and_then(|r| r.strip_suffix("/finalize"));
                (post_user && is_slug(slug) && id.is_some_and(is_slug) && clip_finalize_body_ok(request.body.as_ref()))
                    .then_some(WebRoute::ClipFinalize)
            }
            None => None,
        };
    }
    if request.path == "/api/v2/clips" {
        let ok = matches!(request.method, HttpMethod::Get) && !user && no_body && clip_query_ok(&request.query);
        return ok.then_some(WebRoute::TopClips);
    }
    if let Some(slug) = request.path.strip_prefix("/api/v2/categories/").and_then(|r| r.strip_suffix("/clips")) {
        let ok = matches!(request.method, HttpMethod::Get) && is_slug(slug) && !user && no_body && clip_query_ok(&request.query);
        return ok.then_some(WebRoute::CategoryClips);
    }
    if let Some(id) = request.path.strip_prefix(WEB_CLIP_PREFIX) {
        let ok = matches!(request.method, HttpMethod::Get) && is_slug(id) && !user && no_body && request.query.is_empty();
        return ok.then_some(WebRoute::Clip);
    }
    if let Some(slug) = request.path.strip_prefix("/api/v2/user/channels/").and_then(|r| r.strip_suffix("/notifications")) {
        let ok = matches!(request.method, HttpMethod::Put)
            && user
            && request.query.is_empty()
            && is_slug(slug)
            && notifications_body_ok(request.body.as_ref());
        return ok.then_some(WebRoute::ChannelNotifications);
    }
    let user_get = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty();
    match request.path.as_str() {
        "/api/v2/user/subscriptions" => return user_get.then_some(WebRoute::Subscriptions),
        _ => {}
    }
    if let Some(rest) = request.path.strip_prefix(WEB_SUBCATEGORIES_PATH) {
        if let Some(slug) = rest.strip_prefix('/').and_then(|r| r.strip_suffix("/toggle-follow")) {
            let ok = matches!(request.method, HttpMethod::Post) && user && no_body && request.query.is_empty() && is_category_slug(slug);
            return ok.then_some(WebRoute::CategoryFollow);
        }
        let get = matches!(request.method, HttpMethod::Get) && !user && no_body;
        if rest.is_empty() {
            let query_ok = request.query.len() <= 2
                && request.query.iter().all(|(k, v)| matches!(k.as_str(), "limit" | "page") && digits(v, 4));
            return (get && query_ok).then_some(WebRoute::Subcategories);
        }
        let slug = rest.strip_prefix('/')?;
        return (get && is_category_slug(slug) && request.query.is_empty()).then_some(WebRoute::Subcategory);
    }
    // The moderators' action feed of a chatroom: GET /api/internal/v1/chatrooms/{id}/events.
    if let Some(room) = request.path.strip_prefix("/api/internal/v1/chatrooms/").and_then(|r| r.strip_suffix("/events")) {
        let ok = matches!(request.method, HttpMethod::Get) && user && no_body && request.query.is_empty() && digits(room, 12);
        return ok.then_some(WebRoute::ModEvents);
    }
    if let Some(rest) = request.path.strip_prefix("/api/v2/chatrooms/") {
        if let Some((room, rest)) = rest.split_once("/celebrations/") {
            let ok = matches!(request.method, HttpMethod::Post)
                && user
                && request.query.is_empty()
                && digits(room, 12)
                && rest.strip_suffix("/action").is_some_and(is_celebration_id)
                && celebration_body_ok(request.body.as_ref());
            return ok.then_some(WebRoute::CelebrationAction);
        }
        let message = rest.split_once("/messages/");
        let ok = matches!(request.method, HttpMethod::Delete)
            && user
            && no_body
            && request.query.is_empty()
            && message.is_some_and(|(room, id)| digits(room, 12) && is_id(id));
        return ok.then_some(WebRoute::ModDeleteMessage);
    }
    let rest = request.path.strip_prefix(WEB_CHANNEL_PREFIX)?;
    match (request.method, rest.split_once('/')) {
        (HttpMethod::Post, Some((slug, "chat-commands"))) => {
            if !(is_slug(slug) && user && request.query.is_empty()) {
                return None;
            }
            if clear_body_ok(request.body.as_ref()) {
                Some(WebRoute::ModClear)
            } else if host_body_ok(request.body.as_ref()) {
                Some(WebRoute::ModHost)
            } else {
                None
            }
        }
        (HttpMethod::Post, Some((slug, "bans"))) => {
            (is_slug(slug) && user && request.query.is_empty() && ban_body_ok(request.body.as_ref())).then_some(WebRoute::ModBan)
        }
        (HttpMethod::Delete, Some((slug, rest))) if rest.starts_with("bans/") => {
            let username = &rest["bans/".len()..];
            (is_slug(slug) && is_slug(username) && user && no_body && request.query.is_empty()).then_some(WebRoute::ModUnban)
        }
        (HttpMethod::Post, Some((slug, "pinned-message"))) => {
            (is_slug(slug) && user && request.query.is_empty() && pin_body_ok(request.body.as_ref())).then_some(WebRoute::ModPin)
        }
        (HttpMethod::Delete, Some((slug, "pinned-message"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::ModUnpin)
        }
        (HttpMethod::Get, Some((slug, "redemptions"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::ModRedemptions)
        }
        (HttpMethod::Post, Some((slug, rest))) if rest == "redemptions/accept" || rest == "redemptions/reject" => {
            let ok = is_slug(slug) && user && request.query.is_empty() && redemption_ids_body_ok(request.body.as_ref());
            ok.then_some(if rest.ends_with("accept") { WebRoute::ModRedemptionsAccept } else { WebRoute::ModRedemptionsReject })
        }
        (HttpMethod::Get, Some((slug, "bans"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::ModBans)
        }
        (HttpMethod::Get, Some((slug, "stream-info"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::StreamInfoRead)
        }
        (HttpMethod::Get | HttpMethod::Put, Some((channel, rest))) if digits(channel, 12) && rest.starts_with("users/") && rest.ends_with("/identity") => {
            let user_id = &rest["users/".len()..rest.len() - "/identity".len()];
            let path_ok = digits(user_id, 12) && user && request.query.is_empty();
            match request.method {
                HttpMethod::Get => (path_ok && no_body).then_some(WebRoute::ChatIdentity),
                _ => (path_ok && chat_identity_body_ok(request.body.as_ref())).then_some(WebRoute::ChatIdentitySave),
            }
        }
        (HttpMethod::Patch, Some((slug, "stream-info"))) => {
            if !(is_slug(slug) && user && request.query.is_empty()) {
                None
            } else if stream_category_body_ok(request.body.as_ref()) {
                Some(WebRoute::StreamCategory)
            } else {
                stream_title_body_ok(request.body.as_ref()).then_some(WebRoute::StreamTitle)
            }
        }
        (HttpMethod::Post, Some((slug, "polls"))) => {
            (is_slug(slug) && user && request.query.is_empty() && poll_create_body_ok(request.body.as_ref())).then_some(WebRoute::PollCreate)
        }
        (HttpMethod::Delete, Some((slug, "polls"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::PollEnd)
        }
        (HttpMethod::Post, Some((slug, "predictions"))) => (is_slug(slug)
            && user
            && request.query.is_empty()
            && prediction_create_body_ok(request.body.as_ref()))
        .then_some(WebRoute::PredictionCreate),
        (HttpMethod::Patch, Some((slug, rest))) if rest.starts_with("predictions/") => {
            let id = &rest["predictions/".len()..];
            (is_slug(slug) && is_id(id) && user && request.query.is_empty() && prediction_update_body_ok(request.body.as_ref()))
                .then_some(WebRoute::PredictionUpdate)
        }
        (HttpMethod::Get, None) if rest == "followed" => {
            let cursor_only = request.query.iter().all(|(k, v)| k == "cursor" && v.chars().all(|c| c.is_ascii_digit()));
            (user && no_body && request.query.len() <= 1 && cursor_only).then_some(WebRoute::Followed)
        }
        (HttpMethod::Get, None) => {
            (is_slug(rest) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Channel)
        }
        (HttpMethod::Get, Some((slug, "points"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::Points)
        }
        (HttpMethod::Get, Some((slug, "rewards"))) => {
            let query_ok = request.query.iter().all(|(k, v)| k == "is_enabled" && matches!(v.as_str(), "true" | "false"));
            (is_slug(slug) && !user && no_body && request.query.len() <= 1 && query_ok).then_some(WebRoute::Rewards)
        }
        (HttpMethod::Post, Some((slug, rest))) if rest.starts_with("rewards/") && rest.ends_with("/redeem") => {
            let id = &rest["rewards/".len()..rest.len() - "/redeem".len()];
            (is_slug(slug) && is_id(id) && user && request.query.is_empty() && redeem_body_ok(request.body.as_ref()))
                .then_some(WebRoute::RedeemReward)
        }
        (HttpMethod::Get, Some((slug, "polls"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Poll)
        }
        (HttpMethod::Post, Some((slug, "polls/vote"))) => {
            (is_slug(slug) && user && request.query.is_empty() && poll_vote_body_ok(request.body.as_ref())).then_some(WebRoute::PollVote)
        }
        (HttpMethod::Get, Some((slug, "predictions/latest"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Prediction)
        }
        (HttpMethod::Post, Some((slug, "predictions/vote"))) => {
            (is_slug(slug) && user && request.query.is_empty() && prediction_bet_body_ok(request.body.as_ref()))
                .then_some(WebRoute::PredictionBet)
        }
        (HttpMethod::Get, Some((slug, "leaderboards"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Leaderboards)
        }
        (HttpMethod::Get, Some((slug, "chatroom"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::ChatRules)
        }
        (HttpMethod::Get, Some((slug, "links"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Links)
        }
        (HttpMethod::Get, Some((channel, rest))) if digits(channel, 12) && rest.starts_with("users/") && rest.ends_with("/messages") => {
            let user_id = &rest["users/".len()..rest.len() - "/messages".len()];
            let query_ok = request.query.len() <= 1 && request.query.iter().all(|(k, v)| k == "cursor" && is_cursor(v));
            (digits(user_id, 12) && user && no_body && query_ok).then_some(WebRoute::ChannelUserMessages)
        }
        (HttpMethod::Get, Some((slug, rest))) if rest.starts_with("users/") => {
            let username = &rest["users/".len()..];
            (is_slug(slug) && is_slug(username) && !user && no_body && request.query.is_empty()).then_some(WebRoute::ChannelUser)
        }
        (HttpMethod::Get, Some((slug, "me"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::ChannelMe)
        }
        (HttpMethod::Get, Some((slug, "info"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::ChannelInfo)
        }
        (HttpMethod::Get, Some((slug, "videos"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Videos)
        }
        (HttpMethod::Get, Some((slug, "goals"))) => {
            (is_slug(slug) && !user && no_body && request.query.is_empty()).then_some(WebRoute::Goals)
        }
        (HttpMethod::Get, Some((slug, "clips"))) => {
            (is_slug(slug) && !user && no_body && clip_query_ok(&request.query)).then_some(WebRoute::Clips)
        }
        (HttpMethod::Post | HttpMethod::Delete, Some((slug, "follow"))) => {
            (is_slug(slug) && user && no_body && request.query.is_empty()).then_some(WebRoute::Follow)
        }
        _ => None,
    }
}

pub(super) fn web_app_route_ok(request: &KickRequest) -> bool {
    let get = matches!(request.method, HttpMethod::Get) && request.body.is_none();
    let anonymous_get = get && request.auth == AuthMode::Auto;
    let path = request.path.as_str();
    let user = request.auth == AuthMode::User;
    let user_get = get && user && request.query.is_empty();
    // Clip creation: POST /api/v1/clips {"video_id"} starts a temporary clip of a recording;
    // POST /api/v1/clips/{id}/finalize {"title", "trim_start", "trim_duration"} publishes it.
    if matches!(request.method, HttpMethod::Post) && user && request.query.is_empty() {
        if path == "/api/v1/clips" {
            return clip_web_initiate_body_ok(request.body.as_ref());
        }
        if let Some(id) = path.strip_prefix("/api/v1/clips/").and_then(|r| r.strip_suffix("/finalize")) {
            return is_slug(id) && clip_web_finalize_body_ok(request.body.as_ref());
        }
    }
    // Chat connection details (which realtime app the chat of a channel lives on): POST /api/v1/realtime/channels/{id}/chat/connection.
    if matches!(request.method, HttpMethod::Post) && request.auth == AuthMode::Auto && request.query.is_empty() {
        if let Some(id) = path.strip_prefix("/api/v1/realtime/channels/").and_then(|r| r.strip_suffix("/chat/connection")) {
            return digits(id, 12) && realtime_connection_body_ok(request.body.as_ref());
        }
        // The token a Centrifugo chat socket connects with (a guest one when signed out): POST /api/v1/realtime/auth/connection.
        if path == "/api/v1/realtime/auth/connection" {
            return realtime_auth_body_ok(request.body.as_ref());
        }
        // The same lookup without a channel: where the signed-in user's own channels (go-live alerts, points) are served.
        if path == "/api/v1/realtime/connection" {
            return realtime_connection_body_ok(request.body.as_ref());
        }
    }
    // The signed-in user's realtime tokens: one for the connection (`user:<id>` instead of a guest) and one per private channel.
    if matches!(request.method, HttpMethod::Post) && user && request.query.is_empty() {
        if path == "/api/v1/realtime/auth/connection" {
            return realtime_auth_body_ok(request.body.as_ref());
        }
        if path == "/api/v1/realtime/auth/channel" {
            return realtime_channel_body_ok(request.body.as_ref());
        }
    }
    // Kicks: the balance and the gift catalog, and sending a gift to a channel (by its channel id).
    if path == "/api/v1/kicks/balance" || path == "/api/v1/kicks/gifts" {
        return user_get;
    }
    if matches!(request.method, HttpMethod::Post) && user && request.query.is_empty() {
        if let Some(channel) = path.strip_prefix("/api/v1/kicks/").and_then(|r| r.strip_suffix("/gift")) {
            return digits(channel, 12) && kicks_gift_body_ok(request.body.as_ref());
        }
    }
    if path == WEB_APP_LEVEL_PATH || path == "/api/v1/drops/progress" || path == "/api/v1/gamification/collectibles" {
        return user_get;
    }
    // Home: the signed-in user's recommended streams and categories, for one language.
    if matches!(path, "/api/v1/recommendations/livestreams" | "/api/v1/recommendations/categories") {
        return get && user && matches!(request.query.as_slice(), [(k, v)] if k == "lang_code" && is_language_code(v));
    }
    // Unban requests (website session). Kick checks the role: a broadcaster or moderator lists and resolves them, a banned viewer
    // reads and sends their own.
    if let Some(rest) = path.strip_prefix("/api/v1/channels/") {
        if let Some((id, tail)) = rest.split_once("/unban-requests") {
            if !digits(id, 12) || !user {
                return false;
            }
            return match (request.method, tail) {
                (HttpMethod::Get, "") => {
                    request.body.is_none()
                        && request.query.len() <= 3
                        && request.query.iter().all(|(k, v)| match k.as_str() {
                            "statuses" => v == "pending",
                            "cursor" => is_cursor(v),
                            "username" => is_slug(v),
                            _ => false,
                        })
                }
                (HttpMethod::Get, "/me") => request.body.is_none() && request.query.is_empty(),
                (HttpMethod::Post, "") => request.query.is_empty() && unban_appeal_body_ok(request.body.as_ref()),
                (HttpMethod::Patch, request_id) => {
                    request_id.strip_prefix('/').is_some_and(is_id)
                        && request.query.is_empty()
                        && matches!(
                            request.body.as_ref(),
                            Some(Value::Object(map)) if map.len() == 1
                                && matches!(map.get("status"), Some(Value::String(s)) if s == "approved" || s == "rejected")
                        )
                }
                _ => false,
            };
        }
    }
    // A channel page: channels like this one (website session).
    if path == "/api/v1/recommendations/channels/similar" {
        let query_ok = request.query.len() == 3
            && request.query.iter().all(|(k, v)| match k.as_str() {
                "lang_code" => is_language_code(v),
                "channel_ids" => digits(v, 12),
                "limit" => digits(v, 2),
                _ => false,
            });
        return get && user && query_ok;
    }
    // A channel page: the top channels by gifted subs in one hour (public), for "#2 in gifted subs this hour".
    if path == "/api/v1/analytics/leaderboard/channels" {
        let query_ok = request.query.len() == 4
            && request.query.iter().all(|(k, v)| match k.as_str() {
                "type" => v == "gifted_subs",
                "interval" => v == "hourly",
                "start_time" => is_utc_second(v),
                "limit" => digits(v, 2),
                _ => false,
            });
        return anonymous_get && query_ok;
    }
    // Home: how many streamers and viewers are live on Kick right now (public).
    if path == "/api/v1/livestreams/live-totals" {
        return anonymous_get && request.query.is_empty();
    }
    // The prizes won (event boxes like GTA VI land here, kick.com/drops/rewards): read only.
    if matches!(path, "/api/v1/rewards" | "/api/v1/rewards/boxed" | "/api/v1/rewards/types") {
        return user_get;
    }
    if path == "/api/v1/gamification/challenges" {
        let query_ok = request.query.len() <= 2
            && request.query.iter().all(|(k, v)| match k.as_str() {
                "recurrence" | "condition_type" => (1..=30).contains(&v.len()) && v.chars().all(|c| c.is_ascii_lowercase() || c == '_'),
                _ => false,
            });
        return get && user && query_ok;
    }
    let post_user = matches!(request.method, HttpMethod::Post) && user && request.query.is_empty();
    if let Some(id) = path.strip_prefix("/api/v1/gamification/challenges/").and_then(|r| r.strip_suffix("/claim")) {
        return post_user && request.body.is_none() && is_id(id);
    }
    if path == "/api/v1/drops/claim" {
        return post_user && drops_claim_body_ok(request.body.as_ref());
    }
    if path == "/api/v1/drops/campaigns" {
        return get && request.query.is_empty();
    }
    let streak = path
        .strip_prefix("/api/v1/gamification/users/")
        .and_then(|rest| rest.strip_suffix("/streak"))
        .is_some_and(|id| digits(id, 12))
        && request.query.is_empty();
    let browse = path == WEB_APP_LIVESTREAMS_PATH
        && request.query.len() <= 5
        && request.query.iter().all(|(k, v)| match k.as_str() {
            "limit" => digits(v, 3),
            "sort" => matches!(v.as_str(), "viewer_count_desc" | "viewer_count_asc" | "start_time_desc" | "start_time_asc"),
            "category_id" => digits(v, 9),
            "language" => is_language_code(v),
            "after" => is_cursor(v),
            _ => false,
        });
    let featured = path == WEB_APP_FEATURED_PATH
        && request.query.len() == 1
        && request.query.iter().all(|(k, v)| k == "language" && is_language_code(v));
    let history = path
        .strip_prefix(WEB_APP_CHAT_PREFIX)
        .and_then(|rest| rest.strip_suffix("/history"))
        .is_some_and(|id| (1..=12).contains(&id.len()) && id.chars().all(|c| c.is_ascii_digit()))
        && (request.query.is_empty() || matches!(request.query.as_slice(), [(k, v)] if k == "start_time" && is_utc_second(v)));
    // Who is chatting right now (public, read-only): GET /api/v1/channels/{id}/chat/active-chatters.
    if let Some(id) = path.strip_prefix("/api/v1/channels/").and_then(|r| r.strip_suffix("/chat/active-chatters")) {
        return anonymous_get && digits(id, 12) && request.query.is_empty();
    }
    // A channel's recordings under the ids clips are made from (public, read-only): GET /api/v1/channels/{id}/videos.
    if let Some(id) = path.strip_prefix("/api/v1/channels/").and_then(|r| r.strip_suffix("/videos")) {
        return anonymous_get && digits(id, 12) && request.query.is_empty();
    }
    // A channel's clips, newest first (public, read-only): GET /api/v1/channels/{id}/clips(?cursor=). This is what kick.com's clips tab
    // lists; the v2 list behind /api/v2/channels/{slug}/clips can be an hour or more behind.
    if let Some(id) = path.strip_prefix("/api/v1/channels/").and_then(|r| r.strip_suffix("/clips")) {
        let query_ok = match request.query.as_slice() {
            [] => true,
            [(k, v)] => k == "cursor" && !v.is_empty() && v.len() <= 200 && v.chars().all(|c| c.is_ascii_alphanumeric() || "=_-".contains(c)),
            _ => false,
        };
        return anonymous_get && digits(id, 12) && query_ok;
    }
    // One clip by its id (public, read-only): GET /api/v1/clips/{id}, which answers for a clip made a moment ago (v2 gives 500 then).
    if let Some(id) = path.strip_prefix("/api/v1/clips/") {
        return anonymous_get && is_slug(id) && request.query.is_empty();
    }
    // Public reads by channel id: the top KICKs gifters, and the Kick event the channel takes part in.
    if let Some(id) = path.strip_prefix("/api/v1/kicks/").and_then(|r| r.strip_suffix("/leaderboard")) {
        return anonymous_get && digits(id, 12) && request.query.is_empty();
    }
    if let Some(id) = path.strip_prefix("/api/v1/channels/").and_then(|r| r.strip_suffix("/event")) {
        return anonymous_get && digits(id, 12) && request.query.is_empty();
    }
    // A recording's seek previews (sprite sheets): GET /api/v1/videos/{video id}/storyboards?interval_secs=10|60|300.
    if let Some(id) = path.strip_prefix("/api/v1/videos/").and_then(|r| r.strip_suffix("/storyboards")) {
        let query_ok = match request.query.as_slice() {
            [] => true,
            [(k, v)] => k == "interval_secs" && matches!(v.as_str(), "10" | "60" | "300"),
            _ => false,
        };
        return anonymous_get && is_id(id) && query_ok;
    }
    // Where a recording plays from (public): POST /api/v1/stream/{video id}/playback, with only the smallest body Kick accepts.
    // The /videos lists stopped carrying the HLS source (2026-12-01); this reply still points into the recording's folder.
    if let Some(id) = path.strip_prefix("/api/v1/stream/").and_then(|r| r.strip_suffix("/playback")) {
        let body = serde_json::json!({ "video_player": { "player": { "player_name": "web" } }, "video_session": {}, "user_session": {} });
        return matches!(request.method, HttpMethod::Post)
            && request.auth == AuthMode::Auto
            && is_id(id)
            && request.query.is_empty()
            && request.body.as_ref() == Some(&body);
    }
    // The dashboard's channel settings, by channel id: the chat settings (read, minimum account age), the banned words (read, add, remove)
    // and whether the viewer count is shown.
    if let Some((id, what)) = path.strip_prefix("/api/v1/channels/").and_then(|r| r.split_once('/')) {
        if !(digits(id, 12) && user && request.query.is_empty()) {
            return false;
        }
        return match (request.method, what) {
            (HttpMethod::Get, "chat/settings" | "chat/banned-words") => request.body.is_none(),
            // The chat modes go here too: the old PUT /api/internal/v1/…/chatroom/settings answers 200 and changes nothing (2026-11-21).
            (HttpMethod::Patch, "chat/settings") => account_age_body_ok(request.body.as_ref()) || chatroom_settings_body_ok(request.body.as_ref()),
            (HttpMethod::Put, "chat/banned-words") => banned_words_body_ok(request.body.as_ref()),
            (HttpMethod::Patch, "settings") => view_count_body_ok(request.body.as_ref()),
            _ => false,
        };
    }
    // Kick events (kick.com/events), public and read-only: the lists, one event by slug or id, its live streams and its clips.
    if let Some(rest) = path.strip_prefix("/api/v1/events/") {
        return anonymous_get && events_route_ok(rest, &request.query);
    }
    anonymous_get && (featured || history || streak || browse)
}

/// What follows /api/v1/events/: `browse?status=live|upcoming` or `browse?collection=featured`, `{event}`, `{event}/streams` and
/// `{event}/clips(?sort_by=view_count|created_at&order=desc)`, where an event is its slug or id.
pub(super) fn events_route_ok(rest: &str, query: &[(String, String)]) -> bool {
    if rest == "browse" {
        return matches!(query, [(k, v)] if (k == "status" && matches!(v.as_str(), "live" | "upcoming")) || (k == "collection" && v == "featured"));
    }
    let (event, what) = rest.split_once('/').unwrap_or((rest, ""));
    if !is_slug(event) {
        return false;
    }
    match what {
        "" | "streams" => query.is_empty(),
        "clips" => {
            query.len() <= 2
                && query.iter().all(|(k, v)| match k.as_str() {
                    "sort_by" => matches!(v.as_str(), "view_count" | "created_at"),
                    "order" => v == "desc",
                    _ => false,
                })
        }
        _ => false,
    }
}

pub(super) fn validate(request: &KickRequest) -> AppResult<()> {
    let path = request.path.as_str();
    // `%XX` escapes are for category slugs only ("Leaf it Alone"): elsewhere an encoded `..`
    // would be resolved by the URL parser and step out of the allowed prefix.
    let escapes_ok = !path.contains('%')
        || (path_escapes_ok(path)
            && request.api == Api::Web
            && matches!(web_route(request), Some(WebRoute::Subcategory | WebRoute::CategoryFollow)));
    if !path.chars().all(is_path_char) || path.contains("//") || !escapes_ok {
        return Err(AppError::invalid_request("path contains forbidden characters"));
    }
    match request.api {
        Api::Official => {
            if !(path.starts_with("/public/v1/") || path.starts_with("/public/v2/")) {
                return Err(AppError::invalid_request("path is outside the public API"));
            }
        }
        Api::Web => {
            if web_route(request).is_none() {
                return Err(AppError::invalid_request("this web API route is not allowed"));
            }
        }
        Api::Search => {
            let only_query = request.query.len() == 1 && request.query[0].0 == "query";
            let ok = path == SEARCH_PATH
                && matches!(request.method, HttpMethod::Get)
                && request.body.is_none()
                && request.auth == AuthMode::Auto
                && only_query;
            if !ok {
                return Err(AppError::invalid_request("only GET /api/v1/search?query= is allowed on the search API"));
            }
        }
        Api::WebApp => {
            if !web_app_route_ok(request) {
                return Err(AppError::invalid_request("this route is not allowed on the web-app API"));
            }
        }
    }
    if request.query.len() > MAX_QUERY_PAIRS {
        return Err(AppError::invalid_request("too many query parameters"));
    }
    for (key, value) in &request.query {
        let key_ok = (1..=40).contains(&key.len()) && key.chars().all(|c| c.is_ascii_lowercase() || c == '_');
        if !key_ok || value.len() > MAX_QUERY_VALUE_LEN {
            return Err(AppError::invalid_request("invalid query parameter"));
        }
    }
    Ok(())
}

/// Whether an `AuthMode::Auto` website/web-app request should attach the stored `session_token` when present
/// (falling back to anonymous on 401): subscriber-only recordings and routes where a session enriches the reply.
pub(super) fn uses_optional_session(request: &KickRequest) -> bool {
    match request.api {
        Api::Web => matches!(
            web_route(request),
            Some(WebRoute::Emotes | WebRoute::Videos | WebRoute::Subcategory | WebRoute::Poll | WebRoute::Prediction | WebRoute::ChannelUser)
        ),
        Api::WebApp => {
            let p = request.path.as_str();
            (matches!(request.method, HttpMethod::Post) && p.starts_with("/api/v1/stream/") && p.ends_with("/playback"))
                || (matches!(request.method, HttpMethod::Get) && p.starts_with("/api/v1/channels/") && p.ends_with("/videos"))
        }
        Api::Official | Api::Search => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kick::rate_limit::*;

    #[test]
    fn polls_can_be_read_and_voted_on_but_only_with_a_plain_option_id() {
        let get = request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/polls");
        assert_eq!(web_route(&get), Some(WebRoute::Poll));

        let mut vote = request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/polls/vote");
        vote.auth = AuthMode::User;
        vote.body = Some(serde_json::json!({ "id": 3 }));
        assert_eq!(web_route(&vote), Some(WebRoute::PollVote));
        vote.body = Some(serde_json::json!({ "id": 3, "extra": true }));
        assert_eq!(web_route(&vote), None);
        vote.body = Some(serde_json::json!({ "id": "3" }));
        assert_eq!(web_route(&vote), None);
        // Starting or ending a poll needs the website session and a well-formed body.
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Delete, "/api/v2/channels/xqc/polls")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/polls")), None);
    }

    fn user_request(method: HttpMethod, path: &str, body: Option<Value>) -> KickRequest {
        KickRequest { api: Api::Web, method, path: path.into(), query: vec![], body, auth: AuthMode::User }
    }

    #[test]
    fn the_bell_of_a_channel_takes_only_on_or_off() {
        let path = "/api/v2/user/channels/xqc/notifications";
        let put = |path: &str, body: Value| web_route(&user_request(HttpMethod::Put, path, Some(body)));
        assert_eq!(put(path, serde_json::json!({ "enabled": false })), Some(WebRoute::ChannelNotifications));
        assert_eq!(put(path, serde_json::json!({ "enabled": "no" })), None);
        assert_eq!(put(path, serde_json::json!({ "enabled": true, "extra": 1 })), None);
        assert_eq!(put("/api/v2/user/channels/a/b/notifications", serde_json::json!({ "enabled": true })), None);
        assert_eq!(web_route(&user_request(HttpMethod::Put, path, None)), None);
        let mut anonymous = user_request(HttpMethod::Put, path, Some(serde_json::json!({ "enabled": true })));
        anonymous.auth = AuthMode::Auto;
        assert_eq!(web_route(&anonymous), None);
    }

    #[test]
    fn the_chat_identity_can_be_read_and_saved() {
        let path = "/api/v2/channels/31234567/users/41234567/identity";
        let body = serde_json::json!({ "badges": ["subscriber", "og"], "badges_v2": [{ "name": "level" }], "color": "#72ACED" });
        assert_eq!(web_route(&user_request(HttpMethod::Get, path, None)), Some(WebRoute::ChatIdentity));
        assert_eq!(web_route(&user_request(HttpMethod::Put, path, Some(body.clone()))), Some(WebRoute::ChatIdentitySave));
        // No colour is an empty string; nothing else about the identity can be written.
        assert!(web_route(&user_request(HttpMethod::Put, path, Some(serde_json::json!({ "badges": [], "badges_v2": [], "color": "" })))).is_some());
        for bad in [
            serde_json::json!({ "badges": [], "badges_v2": [], "color": "red" }),
            serde_json::json!({ "badges": [], "badges_v2": [] }),
            serde_json::json!({ "badges": [], "badges_v2": [], "color": "", "admin": true }),
            serde_json::json!({ "badges": ["<b>"], "badges_v2": [], "color": "" }),
            serde_json::json!({ "badges": [], "badges_v2": [{ "name": "level", "x": 1 }], "color": "" }),
            serde_json::json!({ "badges": [], "badges_v2": ["level"], "color": "" }),
        ] {
            assert_eq!(web_route(&user_request(HttpMethod::Put, path, Some(bad))), None);
        }
        assert_eq!(web_route(&user_request(HttpMethod::Put, path, None)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Get, path, Some(body.clone()))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Put, "/api/v2/channels/rivercat/users/41234567/identity", Some(body.clone()))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Put, "/api/v2/channels/31234567/users/abc/identity", Some(body.clone()))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, path, None)), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, path)), None);
    }

    #[test]
    fn the_stream_category_can_be_changed_with_nothing_else() {
        let patch = |path: &str, body: Option<Value>| user_request(HttpMethod::Patch, path, body);
        assert_eq!(
            web_route(&patch("/api/v2/channels/rivercat/stream-info", Some(serde_json::json!({ "category_id": 15 })))),
            Some(WebRoute::StreamCategory)
        );
        // Only that field: not the title, the mature flag or anything else of the stream.
        assert_eq!(web_route(&patch("/api/v2/channels/rivercat/stream-info", Some(serde_json::json!({ "category_id": 15, "title": "x" })))), None);
        assert_eq!(web_route(&patch("/api/v2/channels/rivercat/stream-info", Some(serde_json::json!({ "is_mature": true })))), None);
        assert_eq!(web_route(&patch("/api/v2/channels/rivercat/stream-info", Some(serde_json::json!({ "category_id": "15" })))), None);
        assert_eq!(web_route(&patch("/api/v2/channels/rivercat/stream-info", Some(serde_json::json!({ "category_id": 0 })))), None);
        assert_eq!(web_route(&patch("/api/v2/channels/rivercat/stream-info", None)), None);
        // Reading it is its own route (the dashboard's stream info), and still needs the website session.
        assert_eq!(web_route(&user_request(HttpMethod::Get, "/api/v2/channels/rivercat/stream-info", None)), Some(WebRoute::StreamInfoRead));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/rivercat/stream-info")), None);
        let mut anonymous = request(Api::Web, HttpMethod::Patch, "/api/v2/channels/rivercat/stream-info");
        anonymous.body = Some(serde_json::json!({ "category_id": 15 }));
        assert_eq!(web_route(&anonymous), None);
    }

    #[test]
    fn a_moderator_can_read_what_a_chatter_wrote() {
        let get = |path: &str, query: Vec<(String, String)>| {
            let mut r = user_request(HttpMethod::Get, path, None);
            r.query = query;
            r
        };
        let path = "/api/v2/channels/31234567/users/41234567/messages";
        assert_eq!(web_route(&get(path, vec![])), Some(WebRoute::ChannelUserMessages));
        assert_eq!(web_route(&get(path, vec![("cursor".into(), "0".into())])), Some(WebRoute::ChannelUserMessages));
        assert_eq!(web_route(&get(path, vec![("cursor".into(), "eyJvIjoiMiJ9".into())])), Some(WebRoute::ChannelUserMessages));
        // Numbers in the path, the website session, one query key and a plain cursor, nothing else.
        assert_eq!(web_route(&get("/api/v2/channels/xqc/users/41234567/messages", vec![])), None);
        assert_eq!(web_route(&get("/api/v2/channels/31234567/users/some_user/messages", vec![])), None);
        assert_eq!(web_route(&get(path, vec![("cursor".into(), "x&admin=1".into())])), None);
        assert_eq!(web_route(&get(path, vec![("limit".into(), "5".into())])), None);
        assert_eq!(web_route(&get(path, vec![("cursor".into(), "1".into()), ("cursor".into(), "2".into())])), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, path)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, path, None)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Post, path, Some(serde_json::json!({})))), None);
        // A card (by name) still goes its own way.
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/users/some_user")), Some(WebRoute::ChannelUser));
    }

    #[test]
    fn a_moderator_can_set_the_stream_title_and_only_that() {
        let patch = |body| user_request(HttpMethod::Patch, "/api/v2/channels/rivercat/stream-info", body);
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": "Ranked all night" })))), Some(WebRoute::StreamTitle));
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": "" })))), None);
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": "x".repeat(101) })))), None);
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": "a\nb" })))), None);
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": "ok", "is_mature": true })))), None);
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "stream_title": 5 })))), None);
        // The category still goes its own way.
        assert_eq!(web_route(&patch(Some(serde_json::json!({ "category_id": 15 })))), Some(WebRoute::StreamCategory));
    }

    #[test]
    fn chat_modes_are_set_with_strict_bodies() {
        let put = |path: &str, body| user_request(HttpMethod::Put, path, body);
        let path = "/api/internal/v1/channels/rivercat/chatroom/settings";
        for ok in [
            serde_json::json!({ "slow_mode": { "enabled": true, "duration_seconds": 30 } }),
            serde_json::json!({ "slow_mode": { "enabled": false } }),
            serde_json::json!({ "emotes_only_mode": { "enabled": true } }),
            serde_json::json!({ "subscribers_only_mode": { "enabled": false } }),
            serde_json::json!({ "followers_only_mode": { "enabled": true, "duration_seconds": 600 } }),
        ] {
            assert_eq!(web_route(&put(path, Some(ok.clone()))), Some(WebRoute::ChatroomSettings), "{ok}");
        }
        for bad in [
            serde_json::json!({}),
            serde_json::json!({ "slow_mode": { "enabled": true, "duration_seconds": 121 } }),
            serde_json::json!({ "slow_mode": { "enabled": true, "duration_seconds": 0 } }),
            serde_json::json!({ "followers_only_mode": { "enabled": true, "duration_seconds": 604_801 } }),
            serde_json::json!({ "emotes_only_mode": { "enabled": true, "duration_seconds": 5 } }),
            serde_json::json!({ "emotes_only_mode": { "enabled": "yes" } }),
            serde_json::json!({ "emotes_only_mode": { "enabled": true, "extra": 1 } }),
            serde_json::json!({ "banned_words": { "enabled": true } }),
            serde_json::json!({ "slow_mode": true }),
        ] {
            assert_eq!(web_route(&put(path, Some(bad.clone()))), None, "{bad}");
        }
        let body = Some(serde_json::json!({ "emotes_only_mode": { "enabled": true } }));
        assert_eq!(web_route(&put("/api/internal/v1/channels/he ddi/chatroom/settings", body.clone())), None);
        assert_eq!(web_route(&user_request(HttpMethod::Post, path, body.clone())), None);
        assert_eq!(web_route(&user_request(HttpMethod::Get, path, None)), None);
        let mut anonymous = request(Api::Web, HttpMethod::Put, path);
        anonymous.body = body;
        assert_eq!(web_route(&anonymous), None);
    }

    #[test]
    fn muting_goes_through_the_silenced_users_routes() {
        let silenced = |method, path: &str, body| user_request(method, path, body);
        assert_eq!(web_route(&silenced(HttpMethod::Get, "/api/v2/silenced-users", None)), Some(WebRoute::SilencedList));
        assert_eq!(
            web_route(&silenced(HttpMethod::Post, "/api/v2/silenced-users", Some(serde_json::json!({ "user_id": 95967454 })))),
            Some(WebRoute::SilencedAdd)
        );
        assert_eq!(web_route(&silenced(HttpMethod::Delete, "/api/v2/silenced-users/95967454", None)), Some(WebRoute::SilencedRemove));
        // Only that body, a real id, no query, and the website session.
        assert_eq!(web_route(&silenced(HttpMethod::Post, "/api/v2/silenced-users", Some(serde_json::json!({ "user_id": "x" })))), None);
        assert_eq!(web_route(&silenced(HttpMethod::Post, "/api/v2/silenced-users", Some(serde_json::json!({ "user_id": 0 })))), None);
        assert_eq!(
            web_route(&silenced(HttpMethod::Post, "/api/v2/silenced-users", Some(serde_json::json!({ "user_id": 5, "extra": 1 })))),
            None
        );
        assert_eq!(web_route(&silenced(HttpMethod::Post, "/api/v2/silenced-users", None)), None);
        assert_eq!(web_route(&silenced(HttpMethod::Get, "/api/v2/silenced-users", Some(serde_json::json!({})))), None);
        assert_eq!(web_route(&silenced(HttpMethod::Delete, "/api/v2/silenced-users/abc", None)), None);
        assert_eq!(web_route(&silenced(HttpMethod::Delete, "/api/v2/silenced-users", None)), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/silenced-users")), None);
    }

    #[test]
    fn chat_can_be_sent_through_the_website_route() {
        let send = |body| user_request(HttpMethod::Post, "/api/v2/messages/send/2429038", Some(body));
        let message = serde_json::json!({ "content": "ahoj", "type": "message", "message_ref": "1760000000000" });
        assert_eq!(web_route(&send(message.clone())), Some(WebRoute::ChatSend));
        let reply = serde_json::json!({
            "content": "jo", "type": "reply", "message_ref": "1760000000001",
            "metadata": { "original_message": { "id": "933d8f28-1476-4055-ad40-4039fa4a6d46", "content": "ahoj" }, "original_sender": { "id": 95967454, "username": "Sjuzaaa" } }
        });
        assert_eq!(web_route(&send(reply.clone())), Some(WebRoute::ChatSend));
        // Anything else is refused: another type, extra fields, an empty message, a reply without its metadata, no session.
        assert_eq!(web_route(&send(serde_json::json!({ "content": "x", "type": "command", "message_ref": "1" }))), None);
        assert_eq!(web_route(&send(serde_json::json!({ "content": "x", "type": "message", "message_ref": "1", "admin": true }))), None);
        assert_eq!(web_route(&send(serde_json::json!({ "content": " ", "type": "message", "message_ref": "1" }))), None);
        assert_eq!(web_route(&send(serde_json::json!({ "content": "x", "type": "reply", "message_ref": "1" }))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Post, "/api/v2/messages/send/abc", Some(message.clone()))), None);
        let mut anonymous = request(Api::Web, HttpMethod::Post, "/api/v2/messages/send/2429038");
        anonymous.body = Some(message);
        assert_eq!(web_route(&anonymous), None);
    }

    #[test]
    fn clip_creation_routes() {
        let init = |body| user_request(HttpMethod::Post, "/api/internal/v1/livestreams/xqc/clips", Some(body));
        assert_eq!(web_route(&init(serde_json::json!({ "duration": 180 }))), Some(WebRoute::ClipInitiate));
        assert_eq!(web_route(&init(serde_json::json!({ "duration": 181 }))), None);
        assert_eq!(web_route(&init(serde_json::json!({ "duration": 30, "x": 1 }))), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/internal/v1/livestreams/xqc/clips")), None);

        let finalize = |body| user_request(HttpMethod::Post, "/api/internal/v1/livestreams/xqc/clips/clip_01ABC/finalize", Some(body));
        let ok = serde_json::json!({ "duration": 30, "start_time": 12, "title": "Nice" });
        assert_eq!(web_route(&finalize(ok)), Some(WebRoute::ClipFinalize));
        assert_eq!(web_route(&finalize(serde_json::json!({ "duration": 30, "start_time": 12, "title": "" }))), None);
        assert_eq!(web_route(&finalize(serde_json::json!({ "duration": 30, "start_time": -1, "title": "x" }))), None);
        assert_eq!(web_route(&finalize(serde_json::json!({ "duration": 30, "start_time": 1, "title": "x", "y": 1 }))), None);

        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/clips/clip_01ABC", None)), None);
    }

    #[test]
    fn moderators_can_start_and_end_polls() {
        let poll = serde_json::json!({ "title": "Which?", "options": ["a", "b"], "duration": 60, "result_display_duration": 15 });
        let create = user_request(HttpMethod::Post, "/api/v2/channels/xqc/polls", Some(poll.clone()));
        assert_eq!(web_route(&create), Some(WebRoute::PollCreate));
        let end = user_request(HttpMethod::Delete, "/api/v2/channels/xqc/polls", None);
        assert_eq!(web_route(&end), Some(WebRoute::PollEnd));

        for bad in [
            serde_json::json!({ "title": "x", "options": ["a"], "duration": 60, "result_display_duration": 15 }),
            serde_json::json!({ "title": "x", "options": ["a", "b", "c", "d", "e", "f", "g"], "duration": 60, "result_display_duration": 15 }),
            serde_json::json!({ "title": "", "options": ["a", "b"], "duration": 60, "result_display_duration": 15 }),
            serde_json::json!({ "title": "x", "options": ["a", "b"], "duration": 0, "result_display_duration": 15 }),
            serde_json::json!({ "title": "x", "options": ["a", "b"], "duration": 60, "result_display_duration": 15, "extra": 1 }),
        ] {
            assert_eq!(web_route(&user_request(HttpMethod::Post, "/api/v2/channels/xqc/polls", Some(bad))), None);
        }
        // Anonymous requests never reach a moderation route.
        let mut anonymous = create;
        anonymous.auth = AuthMode::Auto;
        assert_eq!(web_route(&anonymous), None);
    }

    #[test]
    fn moderators_can_run_predictions() {
        let create = serde_json::json!({ "title": "Win?", "outcomes": ["Yes", "No"], "duration": 120 });
        let request = user_request(HttpMethod::Post, "/api/v2/channels/xqc/predictions", Some(create));
        assert_eq!(web_route(&request), Some(WebRoute::PredictionCreate));
        let three = serde_json::json!({ "title": "Win?", "outcomes": ["a", "b", "c"], "duration": 120 });
        assert_eq!(web_route(&user_request(HttpMethod::Post, "/api/v2/channels/xqc/predictions", Some(three))), None);

        let patch = |body: Value| user_request(HttpMethod::Patch, "/api/v2/channels/xqc/predictions/01ABC-def", Some(body));
        assert_eq!(web_route(&patch(serde_json::json!({ "state": "LOCKED" }))), Some(WebRoute::PredictionUpdate));
        assert_eq!(web_route(&patch(serde_json::json!({ "state": "CANCELLED" }))), Some(WebRoute::PredictionUpdate));
        assert_eq!(
            web_route(&patch(serde_json::json!({ "state": "RESOLVED", "winning_outcome_id": "o1" }))),
            Some(WebRoute::PredictionUpdate)
        );
        assert_eq!(web_route(&patch(serde_json::json!({ "state": "RESOLVED" }))), None);
        assert_eq!(web_route(&patch(serde_json::json!({ "state": "LOCKED", "winning_outcome_id": "o1" }))), None);
        assert_eq!(web_route(&patch(serde_json::json!({ "state": "ACTIVE" }))), None);
    }

    #[test]
    fn viewers_can_answer_their_sub_anniversary() {
        let id = "chceleb_01M6FECM603ZYRRTE0DGAJF86E";
        let path = format!("/api/v2/chatrooms/12345/celebrations/{id}/action");
        let post = |path: &str, body| user_request(HttpMethod::Post, path, Some(body));
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "consume", "message": "hi" }))), Some(WebRoute::CelebrationAction));
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "defer" }))), Some(WebRoute::CelebrationAction));
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "dismiss" }))), Some(WebRoute::CelebrationAction));
        // Only the three actions, a message only with consume, and a chat-sized one.
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "ban" }))), None);
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "defer", "message": "x" }))), None);
        assert_eq!(web_route(&post(&path, serde_json::json!({ "action": "consume", "message": "x".repeat(501) }))), None);
        assert_eq!(web_route(&post("/api/v2/chatrooms/xqc/celebrations/abc/action", serde_json::json!({ "action": "defer" }))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Get, &path, None)), None);
    }

    #[test]
    fn moderators_can_delete_messages_and_clear_chat() {
        let id = "d1f0c2a4-5b6e-4f7a-8c9d-0e1f2a3b4c5d";
        let delete = user_request(HttpMethod::Delete, &format!("/api/v2/chatrooms/12345/messages/{id}"), None);
        assert_eq!(web_route(&delete), Some(WebRoute::ModDeleteMessage));
        // The chatroom is numeric and a message needs an id.
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/chatrooms/xqc/messages/abc", None)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/chatrooms/12345/messages/", None)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Get, "/api/v2/chatrooms/12345/messages/abc", None)), None);

        let events = |method, path: &str| user_request(method, path, None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/chatrooms/12345/events")), Some(WebRoute::ModEvents));
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/chatrooms/xqc/events")), None);
        assert_eq!(web_route(&events(HttpMethod::Delete, "/api/internal/v1/chatrooms/12345/events")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/internal/v1/chatrooms/12345/events")), None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/channels/nightowl/events")), Some(WebRoute::ChannelEvents));
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/channels/a%2Fb/events")), None);
        assert_eq!(web_route(&events(HttpMethod::Post, "/api/internal/v1/channels/nightowl/events")), None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/user/moderators")), Some(WebRoute::ModeratedChannels));
        let team = "/api/internal/v1/channels/nightowl/community/moderators";
        assert_eq!(web_route(&events(HttpMethod::Get, team)), Some(WebRoute::ChannelModerators));
        assert_eq!(web_route(&events(HttpMethod::Post, team)), None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/internal/v1/channels/a%2Fb/community/moderators")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, team)), None);
        let mut stats = events(HttpMethod::Get, "/api/internal/v1/channels/nightowl/stats");
        stats.query = vec![("start".into(), "2026-12-07".into()), ("end".into(), "2026-12-14".into())];
        assert_eq!(web_route(&stats), Some(WebRoute::ChannelStats));
        stats.query = vec![("start".into(), "2026-12-07".into()), ("end".into(), "tomorrow!!".into())];
        assert_eq!(web_route(&stats), None);
        stats.query = vec![];
        assert_eq!(web_route(&stats), None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/v2/channels/nightowl/subscribers/last")), Some(WebRoute::SubscriberCounts));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/nightowl/subscribers/last")), None);
        assert_eq!(web_route(&events(HttpMethod::Post, "/api/internal/v1/user/moderators")), None);
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/v2/channels/nightowl/stream-info")), Some(WebRoute::StreamInfoRead));
        assert_eq!(web_route(&events(HttpMethod::Get, "/api/v2/channels/a%2Fb/stream-info")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/nightowl/stream-info")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/internal/v1/user/moderators")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/internal/v1/channels/nightowl/events")), None);

        let clear = user_request(HttpMethod::Post, "/api/v2/channels/xqc/chat-commands", Some(serde_json::json!({ "command": "clear" })));
        assert_eq!(web_route(&clear), Some(WebRoute::ModClear));
        let host = |body: Value| user_request(HttpMethod::Post, "/api/v2/channels/xqc/chat-commands", Some(body));
        assert_eq!(web_route(&host(serde_json::json!({ "command": "host", "parameter": "a_b-1" }))), Some(WebRoute::ModHost));
        assert_eq!(web_route(&host(serde_json::json!({ "command": "host" }))), None);
        assert_eq!(web_route(&host(serde_json::json!({ "command": "host", "parameter": "a/b" }))), None);
        assert_eq!(web_route(&host(serde_json::json!({ "command": "host", "parameter": "" }))), None);
        assert_eq!(web_route(&host(serde_json::json!({ "command": "host", "parameter": "a", "extra": 1 }))), None);
        assert_eq!(web_route(&host(serde_json::json!({ "command": "ban", "parameter": "a" }))), None);

        // Pinning sends Kick's own message object with a length; unpinning needs no body.
        let pin = |body: Value| user_request(HttpMethod::Post, "/api/v2/channels/xqc/pinned-message", Some(body));
        let message = serde_json::json!({ "id": "a1b2-c3", "content": "hello", "sender": { "id": 5, "username": "x" } });
        assert_eq!(web_route(&pin(serde_json::json!({ "message": message, "duration": 1200 }))), Some(WebRoute::ModPin));
        assert_eq!(web_route(&pin(serde_json::json!({ "message": message, "duration": 0 }))), None);
        assert_eq!(web_route(&pin(serde_json::json!({ "message": message }))), None);
        assert_eq!(web_route(&pin(serde_json::json!({ "message": { "content": "no id" }, "duration": 60 }))), None);
        assert_eq!(web_route(&pin(serde_json::json!({ "message": message, "duration": 60, "extra": 1 }))), None);
        assert_eq!(web_route(&pin(serde_json::json!({ "message": { "id": "a", "content": "x".repeat(2000) }, "duration": 60 }))), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/channels/xqc/pinned-message", None)), Some(WebRoute::ModUnpin));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Delete, "/api/v2/channels/xqc/pinned-message")), None);

        // Redemptions: list, then accept or reject by id; the website session only.
        let redeem = |path: &str, body: Value| user_request(HttpMethod::Post, path, Some(body));
        let ids = serde_json::json!({ "redemption_ids": ["01M612S9Q6K55D0ZNZFWVASE74"] });
        assert_eq!(web_route(&user_request(HttpMethod::Get, "/api/v2/channels/xqc/redemptions", None)), Some(WebRoute::ModRedemptions));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/redemptions")), None);
        assert_eq!(web_route(&redeem("/api/v2/channels/xqc/redemptions/accept", ids.clone())), Some(WebRoute::ModRedemptionsAccept));
        assert_eq!(web_route(&redeem("/api/v2/channels/xqc/redemptions/reject", ids.clone())), Some(WebRoute::ModRedemptionsReject));
        assert_eq!(web_route(&redeem("/api/v2/channels/xqc/redemptions/delete", ids)), None);
        assert_eq!(web_route(&redeem("/api/v2/channels/xqc/redemptions/accept", serde_json::json!({ "redemption_ids": [] }))), None);
        assert_eq!(web_route(&redeem("/api/v2/channels/xqc/redemptions/reject", serde_json::json!({ "redemption_ids": ["a"], "x": 1 }))), None);

        // Lifting a ban by name: the website session only, no body.
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/channels/xqc/bans/some_user", None)), Some(WebRoute::ModUnban));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Delete, "/api/v2/channels/xqc/bans/some_user")), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/channels/xqc/bans/a%2Fb", None)), None);
        assert_eq!(web_route(&user_request(HttpMethod::Delete, "/api/v2/channels/xqc/bans/", None)), None);

        // The ban list is read with the website session only.
        assert_eq!(web_route(&user_request(HttpMethod::Get, "/api/v2/channels/xqc/bans", None)), Some(WebRoute::ModBans));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/bans")), None);

        // Banning and timing out by name: a permanent ban, or a timeout with minutes; nothing else.
        let ban = |body: Value| user_request(HttpMethod::Post, "/api/v2/channels/xqc/bans", Some(body));
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "some_user", "permanent": true }))), Some(WebRoute::ModBan));
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": true, "reason": "spam" }))), Some(WebRoute::ModBan));
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": false, "duration": 10 }))), Some(WebRoute::ModBan));
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": false }))), None);
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": true, "duration": 10 }))), None);
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": false, "duration": 0 }))), None);
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a b", "permanent": true }))), None);
        assert_eq!(web_route(&ban(serde_json::json!({ "banned_username": "a", "permanent": true, "extra": 1 }))), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/bans")), None);
    }

    #[test]
    fn predictions_can_be_read_and_bet_on_only_with_an_outcome_and_an_amount() {
        let get = request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/predictions/latest");
        assert_eq!(web_route(&get), Some(WebRoute::Prediction));

        let mut bet = request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/predictions/vote");
        bet.auth = AuthMode::User;
        bet.body = Some(serde_json::json!({ "outcome_id": "01ABC-def", "amount": 500 }));
        assert_eq!(web_route(&bet), Some(WebRoute::PredictionBet));
        bet.body = Some(serde_json::json!({ "outcome_id": 7, "amount": 1 }));
        assert_eq!(web_route(&bet), Some(WebRoute::PredictionBet));
        bet.body = Some(serde_json::json!({ "outcome_id": 7, "amount": 0 }));
        assert_eq!(web_route(&bet), None);
        bet.body = Some(serde_json::json!({ "outcome_id": 7, "amount": 5, "extra": 1 }));
        assert_eq!(web_route(&bet), None);
        bet.body = Some(serde_json::json!({ "outcome_id": "a/b", "amount": 5 }));
        assert_eq!(web_route(&bet), None);
        // Creating a prediction needs the website session and a well-formed body.
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/predictions")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/predictions/recent")), None);
    }

    fn request(api: Api, method: HttpMethod, path: &str) -> KickRequest {
        KickRequest { api, method, path: path.into(), query: vec![], body: None, auth: AuthMode::Auto }
    }

    #[test]
    fn clips_of_recordings_start_at_a_position() {
        let mut start = request(Api::WebApp, HttpMethod::Post, "/api/v1/clips");
        start.auth = AuthMode::User;
        let id = "01a1dc39-53f8-7a6d-9a47-80b450da6c52";
        for (body, ok) in [
            (serde_json::json!({ "video_id": id }), true),
            (serde_json::json!({ "video_id": id, "position": 3600 }), true),
            (serde_json::json!({ "video_id": id, "position": -1 }), false),
            (serde_json::json!({ "video_id": id, "position": 1.5 }), false),
            (serde_json::json!({ "video_id": id, "title": "x" }), false),
            (serde_json::json!({ "position": 10 }), false),
        ] {
            start.body = Some(body.clone());
            assert_eq!(validate(&start).is_ok(), ok, "{body}");
        }
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/668/videos")).is_ok());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/xqc/videos")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Delete, "/api/v1/channels/668/videos")).is_err());

        let body = serde_json::json!({ "video_player": { "player": { "player_name": "web" } }, "video_session": {}, "user_session": {} });
        let mut playback = request(Api::WebApp, HttpMethod::Post, "/api/v1/stream/01a22738-16c8-7ef3-9d94-0f98123d7af6/playback");
        playback.body = Some(body.clone());
        assert!(validate(&playback).is_ok());
        playback.body = Some(serde_json::json!({ "video_player": { "player": { "player_name": "web" } } }));
        assert!(validate(&playback).is_err());
        let mut odd = request(Api::WebApp, HttpMethod::Post, "/api/v1/stream/a%2Fb/playback");
        odd.body = Some(body);
        assert!(validate(&odd).is_err());

        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/kicks/875396/leaderboard")).is_ok());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/kicks/adinross/leaderboard")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/875396/event")).is_ok());
        let mut storyboards = request(Api::WebApp, HttpMethod::Get, "/api/v1/videos/01a22738-16c8-7ef3-9d94-0f98123d7af6/storyboards");
        storyboards.query = vec![("interval_secs".into(), "10".into())];
        assert!(validate(&storyboards).is_ok());
        storyboards.query = vec![("interval_secs".into(), "7".into())];
        assert!(validate(&storyboards).is_err());
        assert!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/goals")) == Some(WebRoute::Goals));
        assert!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/goals")).is_none());
    }

    #[test]
    fn the_chat_connection_lookup_is_allowed_for_the_spoken_providers_only() {
        let path = "/api/v1/realtime/channels/2436560/chat/connection";
        let mut lookup = request(Api::WebApp, HttpMethod::Post, path);
        assert!(validate(&lookup).is_err());
        let body = |providers: serde_json::Value| {
            serde_json::json!({ "client": { "id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "type": "web" }, "capabilities": { "accepted_providers": providers } })
        };
        lookup.body = Some(body(serde_json::json!([{ "provider": "pusher" }])));
        assert!(validate(&lookup).is_ok());
        lookup.body = Some(body(serde_json::json!([{ "provider": "pusher" }, { "provider": "centrifugo" }])));
        assert!(validate(&lookup).is_ok());
        lookup.body = Some(body(serde_json::json!([{ "provider": "centrifugo" }])));
        assert!(validate(&lookup).is_err());
        lookup.body = Some(body(serde_json::json!([{ "provider": "ably" }])));
        assert!(validate(&lookup).is_err());
        lookup.body = Some(body(serde_json::json!([{ "provider": "pusher" }])));
        lookup.path = "/api/v1/realtime/channels/abc/chat/connection".into();
        assert!(validate(&lookup).is_err());
    }

    #[test]
    fn the_centrifugo_guest_token_takes_only_a_client_id() {
        let mut auth = request(Api::WebApp, HttpMethod::Post, "/api/v1/realtime/auth/connection");
        assert!(validate(&auth).is_err());
        auth.body = Some(serde_json::json!({ "client_id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab" }));
        assert!(validate(&auth).is_ok());
        auth.body = Some(serde_json::json!({ "client_id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "x": 1 }));
        assert!(validate(&auth).is_err());
        auth.body = Some(serde_json::json!({ "client_id": "not an id" }));
        assert!(validate(&auth).is_err());
    }

    #[test]
    fn the_app_connection_lookup_takes_the_chat_lookup_body() {
        let mut lookup = request(Api::WebApp, HttpMethod::Post, "/api/v1/realtime/connection");
        let body = |providers: serde_json::Value| {
            serde_json::json!({ "client": { "id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "type": "web" }, "capabilities": { "accepted_providers": providers } })
        };
        assert!(validate(&lookup).is_err());
        lookup.body = Some(body(serde_json::json!([{ "provider": "pusher" }, { "provider": "centrifugo" }])));
        assert!(validate(&lookup).is_ok());
        lookup.body = Some(serde_json::json!({ "client": { "id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "type": "web" }, "x": 1 }));
        assert!(validate(&lookup).is_err());
    }

    #[test]
    fn the_signed_in_connection_token_takes_only_a_client_id() {
        let mut auth = request(Api::WebApp, HttpMethod::Post, "/api/v1/realtime/auth/connection");
        auth.auth = AuthMode::User;
        auth.body = Some(serde_json::json!({ "client_id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab" }));
        assert!(validate(&auth).is_ok());
        auth.body = Some(serde_json::json!({ "client_id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "x": 1 }));
        assert!(validate(&auth).is_err());
    }

    #[test]
    fn the_private_channel_token_takes_only_the_users_own_channels() {
        let mut auth = request(Api::WebApp, HttpMethod::Post, "/api/v1/realtime/auth/channel");
        auth.auth = AuthMode::User;
        for channel in ["private-userfeed.123", "private-channelpoints-123"] {
            auth.body = Some(serde_json::json!({ "channel": channel }));
            assert!(validate(&auth).is_ok(), "{channel}");
        }
        for channel in ["chatrooms.1.v2", "private-userfeed.abc", "private-channel_1", "private-userfeed.", "private-userfeed.1234567890123"] {
            auth.body = Some(serde_json::json!({ "channel": channel }));
            assert!(validate(&auth).is_err(), "{channel}");
        }
        auth.body = Some(serde_json::json!({ "channel": "private-userfeed.123", "x": 1 }));
        assert!(validate(&auth).is_err());
        auth.body = Some(serde_json::json!({ "channel": "private-userfeed.123" }));
        auth.auth = AuthMode::Auto;
        assert!(validate(&auth).is_err());
        auth.auth = AuthMode::User;
        auth.query = vec![("a".into(), "b".into())];
        assert!(validate(&auth).is_err());
    }

    #[test]
    fn official_paths_must_stay_in_public_api() {
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1/channels")).is_ok());
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/private/v1/x")).is_err());
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1/../x")).is_err());
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1//x")).is_err());
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1/x?y=1")).is_err());
    }

    #[test]
    fn category_slugs_may_be_percent_encoded() {
        let get = |p: &str| validate(&request(Api::Web, HttpMethod::Get, p));
        assert!(get("/api/v1/subcategories/just-chatting").is_ok());
        assert!(get("/api/v1/subcategories/Leaf%20it%20Alone").is_ok());
        assert!(get("/api/v1/subcategories/Assassin%27s%20Creed").is_ok());
        assert!(get("/api/v1/subcategories/Pok%C3%A9mon").is_ok());
        assert!(get("/api/v1/subcategories/Leaf it Alone").is_err());
        assert!(get("/api/v1/subcategories/a%2Fb").is_err());
        assert!(get("/api/v1/subcategories/%2E%2E").is_err());
        assert!(get("/api/v1/subcategories/%0A").is_err());
        assert!(get("/api/v1/subcategories/%C3").is_err());
        assert!(get("/api/v1/subcategories/a%2").is_err());
        assert!(get("/api/v1/subcategories/a%zz").is_err());
        let mut follow = request(Api::Web, HttpMethod::Post, "/api/v1/subcategories/Leaf%20it%20Alone/toggle-follow");
        follow.auth = AuthMode::User;
        assert!(validate(&follow).is_ok());
        // Other routes keep strict slugs.
        assert!(get("/api/v2/channels/a%20b/leaderboards").is_err());
        // Escapes are only for those two routes: an encoded `..` must not leave the public API.
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1/%2E%2E/x")).is_err());
        assert!(validate(&request(Api::Official, HttpMethod::Get, "/public/v1/channels%20x")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams%2F")).is_err());
    }

    #[test]
    fn web_api_only_allows_channel_lookup() {
        let mut subs = request(Api::Web, HttpMethod::Get, "/api/v1/subcategories");
        subs.query = vec![("limit".into(), "32".into()), ("page".into(), "2".into())];
        assert!(validate(&subs).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v1/subcategories/just-chatting")).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v1/subcategoriesx")).is_err());
        let mut browse = request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams");
        browse.query = vec![("category_id".into(), "15".into()), ("sort".into(), "viewer_count_desc".into()), ("after".into(), "eyJvIjoiMiJ9".into())];
        assert!(validate(&browse).is_ok());
        browse.query.push(("evil".into(), "1".into()));
        assert!(validate(&browse).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/gamification/users/123/streak")).is_ok());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/gamification/user/level")).is_err());
        let mut level = request(Api::WebApp, HttpMethod::Get, "/api/v1/gamification/user/level");
        level.auth = AuthMode::User;
        assert!(validate(&level).is_ok());
        let user_req = |api, method, path: &str| {
            let mut r = request(api, method, path);
            r.auth = AuthMode::User;
            r
        };
        assert!(validate(&user_req(Api::Web, HttpMethod::Post, "/api/v1/subcategories/just-chatting/toggle-follow")).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Post, "/api/v1/subcategories/just-chatting/toggle-follow")).is_err());
        assert!(validate(&user_req(Api::Web, HttpMethod::Get, "/api/v2/user/subscriptions")).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/rivercat/leaderboards")).is_ok());
        assert!(validate(&user_req(Api::Web, HttpMethod::Get, "/api/v2/channels/rivercat/points")).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/rivercat/rewards")).is_ok());
        let mut redeem = user_req(Api::Web, HttpMethod::Post, "/api/v2/channels/rivercat/rewards/01abc/redeem");
        assert!(validate(&redeem).is_err());
        redeem.body = Some(serde_json::json!({ "transaction_id": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab", "message": "hi" }));
        assert!(validate(&redeem).is_ok());
        redeem.body = Some(serde_json::json!({ "transaction_id": "x", "cost": 0 }));
        assert!(validate(&redeem).is_err());
        assert!(validate(&user_req(Api::WebApp, HttpMethod::Post, "/api/v1/gamification/challenges/abc-123/claim")).is_ok());
        assert!(validate(&user_req(Api::WebApp, HttpMethod::Get, "/api/v1/drops/progress")).is_ok());
        assert!(validate(&user_req(Api::WebApp, HttpMethod::Get, "/api/v1/rewards")).is_ok());
        assert!(validate(&user_req(Api::WebApp, HttpMethod::Post, "/api/v1/rewards/mark-unboxed")).is_err());
        let mut claim = user_req(Api::WebApp, HttpMethod::Post, "/api/v1/drops/claim");
        assert!(validate(&claim).is_err());
        claim.body = Some(serde_json::json!({ "reward_id": "r1", "campaign_id": 7 }));
        assert!(validate(&claim).is_ok());
        claim.body = Some(serde_json::json!({ "reward_id": "r1", "campaign_id": 7, "x": 1 }));
        assert!(validate(&claim).is_err());
        let mut search = request(Api::Search, HttpMethod::Get, "/api/v1/search");
        search.query = vec![("query".into(), "rivercat".into())];
        assert!(validate(&search).is_ok());
        search.query.push(("page".into(), "2".into()));
        assert!(validate(&search).is_err());
        assert!(validate(&request(Api::Search, HttpMethod::Get, "/api/v1/other")).is_err());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc")).is_ok());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/followed/x")).is_err());
        assert!(validate(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc")).is_err());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v1/user")).is_err());
        assert!(validate(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/")).is_err());
    }

    #[test]
    fn channel_settings_routes_are_chat_settings_banned_words_and_view_count() {
        let user_req = |method, path: &str, body: Option<Value>| KickRequest { api: Api::WebApp, method, path: path.into(), query: vec![], body, auth: AuthMode::User };
        let ok = |method, path: &str, body: Option<Value>| validate(&user_req(method, path, body)).is_ok();
        assert!(ok(HttpMethod::Get, "/api/v1/channels/31234567/chat/settings", None));
        assert!(ok(HttpMethod::Get, "/api/v1/channels/31234567/chat/banned-words", None));
        assert!(!ok(HttpMethod::Get, "/api/v1/channels/xqc/chat/settings", None));
        assert!(!ok(HttpMethod::Get, "/api/v1/channels/31234567/chat/other", None));

        let age = |body: Value| ok(HttpMethod::Patch, "/api/v1/channels/31234567/chat/settings", Some(body));
        assert!(age(serde_json::json!({ "minimum_account_age": { "enabled": true, "duration_seconds": 3600 } })));
        assert!(age(serde_json::json!({ "minimum_account_age": { "enabled": false } })));
        assert!(!age(serde_json::json!({ "minimum_account_age": { "enabled": true, "duration_seconds": 0 } })));
        assert!(!age(serde_json::json!({ "minimum_account_age": { "enabled": true, "extra": 1 } })));
        assert!(!age(serde_json::json!({ "minimum_account_age": { "enabled": true }, "slow_mode": { "enabled": true } })));
        assert!(!age(serde_json::json!({ "enabled": true })));
        assert!(age(serde_json::json!({ "emotes_only_mode": { "enabled": true } })));
        assert!(age(serde_json::json!({ "slow_mode": { "enabled": true, "duration_seconds": 5 } })));
        assert!(!age(serde_json::json!({ "slow_mode": { "enabled": true, "duration_seconds": 121 } })));
        assert!(!age(serde_json::json!({ "emotes_only_mode": { "enabled": true, "extra": 1 } })));

        let words = |body: Value| ok(HttpMethod::Put, "/api/v1/channels/31234567/chat/banned-words", Some(body));
        assert!(words(serde_json::json!({ "additions": [{ "word": "spam", "permission": "PUBLIC" }], "removals": [] })));
        assert!(words(serde_json::json!({ "additions": [], "removals": [{ "word": "spam", "permission": "PUBLIC" }] })));
        assert!(!words(serde_json::json!({ "additions": [{ "word": "", "permission": "PUBLIC" }], "removals": [] })));
        assert!(!words(serde_json::json!({ "additions": [{ "word": "spam", "permission": "OWNER" }], "removals": [] })));
        assert!(!words(serde_json::json!({ "additions": [{ "word": "spam", "permission": "PUBLIC" }] })));
        assert!(!words(serde_json::json!({ "additions": [{ "word": "spam", "permission": "PUBLIC", "x": 1 }], "removals": [] })));

        let view = |body: Value| ok(HttpMethod::Patch, "/api/v1/channels/31234567/settings", Some(body));
        assert!(view(serde_json::json!({ "show_view_count": false })));
        assert!(!view(serde_json::json!({ "show_view_count": "no" })));
        assert!(!view(serde_json::json!({ "show_view_count": true, "other": 1 })));
        assert!(!ok(HttpMethod::Delete, "/api/v1/channels/31234567/settings", None));
        // The website session only.
        let anonymous = KickRequest { api: Api::WebApp, method: HttpMethod::Get, path: "/api/v1/channels/31234567/chat/settings".into(), query: vec![], body: None, auth: AuthMode::Auto };
        assert!(validate(&anonymous).is_err());
    }

    #[test]
    fn kicks_routes_are_the_balance_the_catalog_and_a_gift() {
        let user_req = |method, path: &str, body: Option<Value>| KickRequest { api: Api::WebApp, method, path: path.into(), query: vec![], body, auth: AuthMode::User };
        assert!(validate(&user_req(HttpMethod::Get, "/api/v1/kicks/balance", None)).is_ok());
        assert!(validate(&user_req(HttpMethod::Get, "/api/v1/kicks/gifts", None)).is_ok());
        let gift = serde_json::json!({ "gift_id": "full_send", "message": "gg", "idempotency_key": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab" });
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/2491431/gift", Some(gift.clone()))).is_ok());
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/2491431/gift", Some(serde_json::json!({ "gift_id": "hype", "idempotency_key": "0f8b79d4-32c7-4e0a-9d1e-1234567890ab" })))).is_ok());
        // A gift spends money: nothing but that body, a numeric channel and the website session.
        let without_key = serde_json::json!({ "gift_id": "hype" });
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/2491431/gift", Some(without_key))).is_err());
        let mut extra = gift.clone();
        extra["amount"] = serde_json::json!(5000);
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/2491431/gift", Some(extra))).is_err());
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/rivercat/gift", Some(gift.clone()))).is_err());
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/2491431/gift", None)).is_err());
        assert!(validate(&user_req(HttpMethod::Delete, "/api/v1/kicks/2491431/gift/5", None)).is_err());
        assert!(validate(&user_req(HttpMethod::Post, "/api/v1/kicks/balance", Some(gift.clone()))).is_err());
        let anonymous = KickRequest { api: Api::WebApp, method: HttpMethod::Get, path: "/api/v1/kicks/balance".into(), query: vec![], body: None, auth: AuthMode::Auto };
        assert!(validate(&anonymous).is_err());
    }

    #[test]
    fn web_follow_routes_require_the_user_token() {
        let mut followed = request(Api::Web, HttpMethod::Get, "/api/v2/channels/followed");
        assert!(validate(&followed).is_err(), "follows need auth=user");
        followed.auth = AuthMode::User;
        assert_eq!(web_route(&followed), Some(WebRoute::Followed));
        followed.query = vec![("cursor".into(), "25".into())];
        assert!(validate(&followed).is_ok());
        followed.query = vec![("cursor".into(), "x&y".into())];
        assert!(validate(&followed).is_err());

        let mut follow = request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/follow");
        follow.auth = AuthMode::User;
        assert_eq!(web_route(&follow), Some(WebRoute::Follow));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/links")), Some(WebRoute::Links));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/chatroom")), Some(WebRoute::ChatRules));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/links")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/videos")), Some(WebRoute::Videos));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/emotes/xqc")), Some(WebRoute::Emotes));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/users/some_user")), Some(WebRoute::ChannelUser));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/users/a/b")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/emotes/xqc/more")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/me")), None); // needs auth=user
        let mut me = request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/me");
        me.auth = AuthMode::User;
        assert_eq!(web_route(&me), Some(WebRoute::ChannelMe));
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/chat/1879755/history")).is_ok());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/chat/pixelfox/history")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Post, "/api/v1/chat/1879755/history")).is_err());
        let mut at = request(Api::WebApp, HttpMethod::Get, "/api/v1/chat/1879755/history");
        at.query = vec![("start_time".into(), "2026-11-02T13:00:00Z".into())];
        assert!(validate(&at).is_ok());
        at.query = vec![("start_time".into(), "2026-11-02T13:00:00.000Z".into())];
        assert!(validate(&at).is_err());
        at.query = vec![("start_time".into(), "2026-11-02T13:00:00Z".into()), ("cursor".into(), "1".into())];
        assert!(validate(&at).is_err());
        at.query = vec![("cursor".into(), "1".into())];
        assert!(validate(&at).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/chat/1879755/send")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/1879755/chat/active-chatters")).is_ok());
        // The 429 wait is process-wide state; this is the only test that touches it.
        assert_eq!(cooldown_left(Api::Web), None);
        let _ = reserve_read_slot(Api::Web);
        assert!(NEXT_READ[host_index(Api::Web)].lock().unwrap().is_some());
        note_rate_limited(Api::Web, None);
        assert!(NEXT_READ[host_index(Api::Web)].lock().unwrap().is_none(), "a 429 clears queued read slots");
        assert!(cooldown_left(Api::Web).is_some_and(|s| (1..=COOLDOWN_BASE_SECS + 1).contains(&s)));
        assert_eq!(cooldown_left(Api::WebApp), None, "another host is not held");
        assert_eq!(web_gate_index(Api::Web), Some(0));
        assert_eq!(web_gate_index(Api::WebApp), Some(1));
        assert_eq!(web_gate_index(Api::Official), None);
        assert_eq!(web_gate_index(Api::Search), None);
        note_rate_limited(Api::Web, Some(30));
        assert!(cooldown_left(Api::Web).is_some_and(|s| s <= COOLDOWN_BASE_SECS + 1), "a 429 already in flight must not stretch the wait");
        note_read_ok(Api::Web);
        *COOLDOWN[host_index(Api::Web)].lock().unwrap() = (None, 0);
        assert_eq!(cooldown_left(Api::Web), None);
        note_rate_limited(Api::Web, Some(1));
        assert!(
            cooldown_left(Api::Web).is_some_and(|s| s >= COOLDOWN_BASE_SECS),
            "a short Retry-After: 1 must not undercut the minimum backoff"
        );
        *COOLDOWN[host_index(Api::Web)].lock().unwrap() = (None, 0);
        assert_eq!(cooldown_left(Api::Web), None);
        assert!(validate(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/xqc/chat/active-chatters")).is_err());
        assert!(validate(&request(Api::WebApp, HttpMethod::Post, "/api/v1/channels/1879755/chat/active-chatters")).is_err());

        let mut clips = request(Api::Web, HttpMethod::Get, "/api/v2/channels/xqc/clips");
        clips.query = vec![
            ("sort".into(), "view".into()),
            ("time".into(), "all".into()),
            ("cursor".into(), r#"{"view":148,"id":"clip_01KP45AZ"}"#.into()),
        ];
        assert_eq!(web_route(&clips), Some(WebRoute::Clips));
        clips.query = vec![("sort".into(), "random".into())];
        assert_eq!(web_route(&clips), None);
        clips.query = vec![("cursor".into(), "x&admin=1".into())];
        assert_eq!(web_route(&clips), None);
        assert!(web_app_route_ok(&request(Api::WebApp, HttpMethod::Get, "/api/v1/clips/clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA")));
        assert!(!web_app_route_ok(&request(Api::WebApp, HttpMethod::Get, "/api/v1/clips/a/b")));
        let mut newest = request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/2436560/clips");
        assert!(web_app_route_ok(&newest));
        newest.query = vec![("cursor".into(), "eyJpZCI6ImNsaXBfMSJ9".into())];
        assert!(web_app_route_ok(&newest));
        newest.query = vec![("cursor".into(), "x&admin=1".into())];
        assert!(!web_app_route_ok(&newest));
        let clip = request(Api::Web, HttpMethod::Get, "/api/v2/clips/clip_01M49ARG7SNWM0R8TB36E2S8SV");
        assert_eq!(web_route(&clip), Some(WebRoute::Clip));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/clips/a/b")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/clips/")), None);
        let mut top = request(Api::Web, HttpMethod::Get, "/api/v2/clips");
        top.query = vec![("sort".into(), "view".into()), ("time".into(), "week".into()), ("cursor".into(), "clip_01M9PRYRSNHKANDH7YGCWFECT8".into())];
        assert_eq!(web_route(&top), Some(WebRoute::TopClips));
        top.query = vec![("sort".into(), "view".into()), ("limit".into(), "1000".into())];
        assert_eq!(web_route(&top), None);
        let mut category = request(Api::Web, HttpMethod::Get, "/api/v2/categories/grand-theft-auto-v/clips");
        category.query = vec![("sort".into(), "view".into()), ("time".into(), "month".into())];
        assert_eq!(web_route(&category), Some(WebRoute::CategoryClips));
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/categories/../clips")), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Get, "/api/v2/categories/a/b/clips")), None);
        top.method = HttpMethod::Post;
        top.query = vec![];
        assert_eq!(web_route(&top), None);
        assert_eq!(web_route(&request(Api::Web, HttpMethod::Post, "/api/v2/clips/clip_01")), None);
        follow.method = HttpMethod::Delete;
        assert!(validate(&follow).is_ok());
        follow.method = HttpMethod::Get;
        assert!(validate(&follow).is_err());

        let mut other = request(Api::Web, HttpMethod::Post, "/api/v2/channels/xqc/subscribe");
        other.auth = AuthMode::User;
        assert!(validate(&other).is_err());
    }

    #[test]
    fn web_app_api_only_allows_featured_by_language() {
        let mut r = request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams/featured");
        r.query = vec![("language".into(), "cs".into())];
        assert!(validate(&r).is_ok());
        r.query = vec![];
        assert!(validate(&r).is_err());
        r.query = vec![("language".into(), "CS;x".into())];
        assert!(validate(&r).is_err());
        r.query = vec![("page".into(), "2".into())];
        assert!(validate(&r).is_err());
        let mut other = request(Api::WebApp, HttpMethod::Get, "/api/v1/users/me");
        other.query = vec![("language".into(), "cs".into())];
        assert!(validate(&other).is_err());
    }

    #[test]
    fn home_recommendations_need_the_session_and_one_language() {
        for path in ["/api/v1/recommendations/livestreams", "/api/v1/recommendations/categories"] {
            let mut r = request(Api::WebApp, HttpMethod::Get, path);
            r.auth = AuthMode::User;
            r.query = vec![("lang_code".into(), "cs".into())];
            assert!(validate(&r).is_ok());
            r.query = vec![];
            assert!(validate(&r).is_err());
            r.query = vec![("lang_code".into(), "CS;x".into())];
            assert!(validate(&r).is_err());
            r.query = vec![("lang_code".into(), "cs".into())];
            r.auth = AuthMode::Auto;
            assert!(validate(&r).is_err());
            r.auth = AuthMode::User;
            r.method = HttpMethod::Post;
            assert!(validate(&r).is_err());
        }
        let totals = request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams/live-totals");
        assert!(validate(&totals).is_ok());
        let mut with_query = request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams/live-totals");
        with_query.query = vec![("x".into(), "1".into())];
        assert!(validate(&with_query).is_err());
    }

    #[test]
    fn unban_requests_are_listed_resolved_and_sent() {
        let with = |method: HttpMethod, path: &str, query: &[(&str, &str)], body: Option<Value>| {
            let mut r = request(Api::WebApp, method, path);
            r.auth = AuthMode::User;
            r.query = query.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            r.body = body;
            validate(&r).is_ok()
        };
        let list = "/api/v1/channels/31234567/unban-requests";
        assert!(with(HttpMethod::Get, list, &[("statuses", "pending")], None));
        assert!(with(HttpMethod::Get, list, &[("statuses", "pending"), ("cursor", "abc123")], None));
        assert!(!with(HttpMethod::Get, list, &[("statuses", "all")], None));
        assert!(!with(HttpMethod::Get, "/api/v1/channels/xqc/unban-requests", &[], None));
        assert!(with(HttpMethod::Get, "/api/v1/channels/31234567/unban-requests/me", &[], None));
        let one = "/api/v1/channels/31234567/unban-requests/01a2b3c4-d5e6";
        assert!(with(HttpMethod::Patch, one, &[], Some(serde_json::json!({ "status": "approved" }))));
        assert!(with(HttpMethod::Patch, one, &[], Some(serde_json::json!({ "status": "rejected" }))));
        assert!(!with(HttpMethod::Patch, one, &[], Some(serde_json::json!({ "status": "approved", "x": 1 }))));
        assert!(!with(HttpMethod::Patch, one, &[], Some(serde_json::json!({ "status": "deleted" }))));
        assert!(!with(HttpMethod::Delete, one, &[], None));
        assert!(with(HttpMethod::Post, list, &[], Some(serde_json::json!({ "reason": "sorry, won't happen again" }))));
        assert!(!with(HttpMethod::Post, list, &[], Some(serde_json::json!({ "reason": "  " }))));
        assert!(!with(HttpMethod::Post, list, &[], Some(serde_json::json!({ "reason": "x".repeat(1001) }))));
        // Without the session nothing goes.
        let mut anon = request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/31234567/unban-requests/me");
        anon.auth = AuthMode::Auto;
        assert!(validate(&anon).is_err());
    }

    #[test]
    fn channel_page_reads_similar_channels_and_the_hourly_gift_top() {
        let q = |pairs: &[(&str, &str)]| pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect::<Vec<_>>();
        let mut similar = request(Api::WebApp, HttpMethod::Get, "/api/v1/recommendations/channels/similar");
        similar.auth = AuthMode::User;
        similar.query = q(&[("lang_code", "cs"), ("channel_ids", "668"), ("limit", "5")]);
        assert!(validate(&similar).is_ok());
        similar.query = q(&[("lang_code", "cs"), ("channel_ids", "668,669"), ("limit", "5")]);
        assert!(validate(&similar).is_err());
        similar.query = q(&[("lang_code", "cs"), ("channel_ids", "668")]);
        assert!(validate(&similar).is_err());

        let mut top = request(Api::WebApp, HttpMethod::Get, "/api/v1/analytics/leaderboard/channels");
        top.query = q(&[("type", "gifted_subs"), ("interval", "hourly"), ("start_time", "2026-12-14T15:00:00Z"), ("limit", "10")]);
        assert!(validate(&top).is_ok());
        top.query = q(&[("type", "kicks"), ("interval", "hourly"), ("start_time", "2026-12-14T15:00:00Z"), ("limit", "10")]);
        assert!(validate(&top).is_err());
        top.query = q(&[("type", "gifted_subs"), ("interval", "hourly"), ("start_time", "yesterday"), ("limit", "10")]);
        assert!(validate(&top).is_err());
        top.query = q(&[("type", "gifted_subs"), ("interval", "hourly"), ("start_time", "2026-12-14T15:00:00Z"), ("limit", "10")]);
        top.auth = AuthMode::User;
        assert!(validate(&top).is_err());
    }

    #[test]
    fn events_are_read_only_and_public() {
        let with = |path: &str, query: &[(&str, &str)]| {
            let mut r = request(Api::WebApp, HttpMethod::Get, path);
            r.query = query.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            r
        };
        for ok in [
            with("/api/v1/events/browse", &[("status", "live")]),
            with("/api/v1/events/browse", &[("status", "upcoming")]),
            with("/api/v1/events/browse", &[("collection", "featured")]),
            with("/api/v1/events/gta-vi-launch", &[]),
            with("/api/v1/events/01a1e6f3-d07b-78ee-92d9-00940d64d184", &[]),
            with("/api/v1/events/gta-vi-launch/streams", &[]),
            with("/api/v1/events/gta-vi-launch/clips", &[("sort_by", "view_count"), ("order", "desc")]),
        ] {
            assert!(validate(&ok).is_ok(), "{} {:?}", ok.path, ok.query);
        }
        for bad in [
            with("/api/v1/events/browse", &[]),
            with("/api/v1/events/browse", &[("status", "ended")]),
            with("/api/v1/events/gta-vi-launch/participants", &[]),
            with("/api/v1/events/gta-vi-launch/invitation-link", &[]),
            with("/api/v1/events/gta-vi-launch/streams", &[("cursor", "x")]),
            with("/api/v1/events/gta-vi-launch/clips", &[("order", "asc;")]),
            with("/api/v1/events/a/b/streams", &[]),
            with("/api/v1/events/", &[]),
        ] {
            assert!(validate(&bad).is_err(), "{} {:?}", bad.path, bad.query);
        }
        let mut signed_in = with("/api/v1/events/gta-vi-launch", &[]);
        signed_in.auth = AuthMode::User;
        assert!(validate(&signed_in).is_err());
        let mut post = with("/api/v1/events/gta-vi-launch", &[]);
        post.method = HttpMethod::Post;
        assert!(validate(&post).is_err());
    }

    #[test]
    fn query_keys_are_restricted() {
        let mut r = request(Api::Official, HttpMethod::Get, "/public/v1/channels");
        r.query = vec![("slug".into(), "xqc".into())];
        assert!(validate(&r).is_ok());
        r.query = vec![("Slug&x".into(), "xqc".into())];
        assert!(validate(&r).is_err());
    }

    #[test]
    fn sub_only_vod_routes_carry_the_optional_session() {
        let mut playback = request(Api::WebApp, HttpMethod::Post, "/api/v1/stream/01a284c3-c058-75c5-9c51-928854cc6736/playback");
        playback.body = Some(serde_json::json!({ "video_player": { "player": { "player_name": "web" } }, "video_session": {}, "user_session": {} }));
        assert!(validate(&playback).is_ok());
        assert!(uses_optional_session(&playback));
        assert!(uses_optional_session(&request(Api::WebApp, HttpMethod::Get, "/api/v1/channels/10415120/videos")));
        assert!(uses_optional_session(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/haiset/videos")));
        assert!(!uses_optional_session(&request(Api::WebApp, HttpMethod::Get, "/api/v1/livestreams/featured")));
        assert!(!uses_optional_session(&request(Api::Web, HttpMethod::Get, "/api/v2/channels/haiset")));
    }
}
