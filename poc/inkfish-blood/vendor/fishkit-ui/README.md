# `fishkit_ui` — Reusable macOS Liquid Glass UI Kit

`fishkit_ui` is a standalone Blood UI package built over `pkg/ui` with **zero**
browser (`fishkit_core`) or AppKit-adapter dependencies. It powers Surffish
(`poc/fishkit/window/main.blood`) and is designed to be depended on directly by
every other macOS Fish app built on Blood + Metal.

For architecture, startup/CPU performance patterns, and a step-by-step guide to
migrating other Fish apps using Surffish as the reference implementation, see
[`FISH_APPS_GUIDE.md`](../../FISH_APPS_GUIDE.md).

---

## 1. Adding `fishkit_ui` to Your App

Add `ui` and `fishkit_ui` to your app's `package.blood`:

```blood
Package {
    name: "my_fish_app"
    entry: "my_fish_app.main"
    deps: [
        Dep {
            name: "ui"
            source: .Blood
            allow_ffi: true
            allow_callbacks: ["blood_ui_live_relayout_cb"]
        }
        Dep {
            name: "fishkit_ui"
            source: .Path { path: "../fishkit/kit/ui" }
            allow_ffi: true
        }
    ]
}
```

> **Note:** `allow_callbacks: ["blood_ui_live_relayout_cb"]` enables smooth
> synchronous macOS live-resize inside `Window.poll_window`.

---

## 2. Module Overview

| Module     | File                                   | Purpose                                                                                                                                                                                      |
| ---------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens     | [`tokens.blood`](tokens.blood)         | Dark/Light `FishPalette`, semantic tones (`IconTone`, `ButtonTone`, `BannerTone`), `ControlSize`, `GlassMaterial`, `glass_knobs`, local `fnv1a_hash`                                         |
| Chrome     | [`chrome.blood`](chrome.blood)         | Window geometry constants, rail width clamp & hover-peek hysteresis, framerate-independent `step_width_anim_dt`, `content_rect`, label truncation/monograms, native wake/command event codes |
| Components | [`components.blood`](components.blood) | Borderless Liquid Glass primitives: buttons, list/compact/setting rows, single-line inputs, banners, segment tabs, typography labels, dividers, and monogram/site badges                     |
| Shell      | [`shell.blood`](shell.blood)           | `GlassShellState` (animated sidebar + shelf + hover-peek + adaptive `poll_wait_ms`), `glass_window_apply`, and layout scaffolds (`topbar_frame`, `inspector_frame`, `settings_frame`)        |
| Tests      | [`ui_tests.blood`](ui_tests.blood)     | Standalone headless `FakeShell` and state-machine unit tests                                                                                                                                 |

---

## 3. Design Tokens (`tokens.blood`)

### Semantic Enums

- **`IconTone`**: `.Muted`, `.Primary`, `.Accent`, `.Danger`
- **`ButtonTone`**: `.Primary` (accent pill), `.Secondary` (soft glass pill), `.Danger` (red tint), `.Ghost` (transparent)
- **`ControlSize`**: `.Compact` (26 pt height, 11.5–12 pt text — inspectors/shelves) | `.Regular` (32 pt height, 12.5–13 pt text — main content & settings)
- **`BannerTone`**: `.Neutral`, `.Accent`, `.Warn`, `.Danger`
- **`GlassMaterial`**: `.Regular` (`0`), `.Clear` (`1`), `.Frost` (`2`), `.Opaque` (`3`)

### Palette & Glass Helpers

```blood
let p = fishkit_ui.palette(ui.tokens.Theme.Dark)
// p.text, p.muted, p.subtle
// p.hover_bg, p.press_bg, p.selected_bg
// p.accent, p.accent_bg, p.danger, p.danger_bg, p.warn, p.warn_bg, p.hairline

let fg = fishkit_ui.tone_color(.Accent, theme)
let mat = fishkit_ui.glass_material_from_u32(saved_mode)
let knobs = fishkit_ui.glass_knobs(mat, theme)
let _ = fishkit_ui.glass_window_apply(mut sh, mat, theme)
```

All chrome surfaces are **borderless** — controls float directly over macOS
`NSGlassEffectView` using whisper-thin translucency (`hover_bg`, `selected_bg`,
`press_bg`) instead of heavy opaque cards or stroked outlines.

---

## 4. Chrome Geometry & Motion (`chrome.blood`)

### Standard macOS Window Constants

| Constant                             | Value                          | Use                                                |
| ------------------------------------ | ------------------------------ | -------------------------------------------------- |
| `TOOLBAR_HEIGHT`                     | `44.0` pt                      | Unified top toolbar / titlebar band                |
| `TRAFFIC_LIGHTS_W`                   | `68.0` pt                      | Left spacer reserving macOS close/min/zoom buttons |
| `RAIL_COLLAPSED_W`                   | `56.0` pt                      | Collapsed icon-rail sidebar width                  |
| `RAIL_WIDTH_MIN` / `DEFAULT` / `MAX` | `164.0` / `220.0` / `350.0` pt | Expanded sidebar bounds                            |
| `SHELF_OPEN_W`                       | `264.0` pt                     | Right inspector shelf width                        |
| `CONTENT_INSET`                      | `8.0` pt                       | Outer glass margin around the primary stage        |

### Motion, Geometry & Text Helpers

- `clamp_rail_width(w: f32) -> f32` — clamps to `[164.0, 350.0]`.
- `rail_width(expanded: bool, saved_width: f32) -> f32` — `56.0` collapsed or clamped `saved_width`.
- `shelf_width(open: bool) -> f32` — `264.0` open or `8.0` closed.
- `content_rect(vw: f32, vh: f32, rail_w: f32, shelf_w: f32) -> ui.Rect` — exact inset stage rect (matches AppKit native sibling constraints).
- `rail_hover_expanded(pinned: bool, expanded: bool, x_pt: i32, wide_w: f32) -> bool` — expands when hovering `< 56 pt`, collapses past `wide_w + 14 pt` or on pointer exit (`x_pt < 0`).
- `step_width_anim_dt(current: f32, target: f32, dt_s: f32, speed: f32) -> f32` — framerate-independent `1 - exp(-speed * dt)` interpolation (typical `speed = 18.0`), snapping within `0.35 pt`.
- `truncate_label(s: str, max_bytes: u64) -> str` — UTF-8 safe ellipsis truncation.
- `badge_host(host: str) -> str`, `site_monogram(host: str) -> str`, `tab_monogram(title: str, fallback_index: u64) -> str`.

### Native Host Event Codes

When an app pairs Blood with an optional ObjC/AppKit adapter (`blood_ui_post_event`), use:

- `FISH_EV_WAKE` (`200u32`) — async native state changed; sync and redraw.
- `FISH_EV_CMD` (`201u32`) — menu/shortcut/native action command in `ev.a`, payload in `ev.b`.

---

## 5. Component Catalog (`components.blood`)

### Buttons & Tiles

| Component            | Dimensions        | Signature & Notes                                                                                                                                                                 |
| -------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `symbol_button`      | `28×28` pt        | `(mut v, key, symbol, label, tone: IconTone, selected: bool, theme, move msg)` — borderless SF Symbol toolbar/footer button with accessibility `describe` and keyboard focus ring |
| `mini_symbol_button` | `22×22` pt        | `(mut v, key, symbol, label, tone: IconTone, theme, move msg)` — compact inline icon action (close, refresh, zoom +/-)                                                            |
| `rail_icon_tile`     | `34×34` pt        | `(mut v, key, symbol, monogram, use_symbol: bool, label, active: bool, theme, move msg)` — collapsed rail or pinned-strip tile                                                    |
| `pill_button`        | `26` or `32` pt H | `(mut v, key, label, tone: ButtonTone, size: ControlSize, fill: bool, theme, move msg)` — separate container & label styles so labels never clip or inherit container padding     |

```blood
fishkit_ui.symbol_button(mut v, "shelf", "sidebar.right", "Inspector", .Muted, s.shell.shelf_open, theme, .ToggleShelf)
fishkit_ui.pill_button(mut v, "save", "Save & Connect", .Primary, .Compact, true, theme, .Connect)
fishkit_ui.pill_button(mut v, "stop", "Stop", .Danger, .Regular, false, theme, .Stop)
```

### Rows

| Component     | Height  | Signature & Notes                                                                                                                                                                                     |
| ------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_row`    | `32` pt | `(mut v, key, symbol, label, trailing, checked, accent, danger, theme, move msg)` — navigation/settings list row; shows `trailing` text or a `checkmark` symbol when `checked && trailing.is_empty()` |
| `compact_row` | `26` pt | `(mut v, key, symbol, label, trailing, checked, accent, danger, theme, move msg)` — dense inspector/shelf row (12 pt label, 11 pt trailing)                                                           |
| `setting_row` | Hug     | `(mut v, key, title, hint, value, active, danger, theme, move msg)` — full-width settings preference with title + muted hint on left and rounded status/action pill on right                          |

```blood
fishkit_ui.list_row(mut v, "nav_gen", "gearshape", "General", "", section == .General, false, false, theme, .SelectGeneral)
fishkit_ui.compact_row(mut v, "ks", "lock.shield", "Kill Switch", if armed { "Armed" } else { "Off" }, false, false, armed, theme, .ToggleKillSwitch)
fishkit_ui.setting_row(mut v, "auto", "Auto-Sleep Tabs", "Hibernate idle background tabs.", "5 min", true, false, theme, .CycleSleep)
```

### Inputs & Status Banners

| Component       | Height          | Signature & Notes                                                                                                                                                                               |
| --------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text_input`    | `26` or `32` pt | `(mut v, key, label, field: ui.TextField, w: ui.Sizing, size: ControlSize, theme, send)` — single-line glass field vertically centered in Metal (`h - pad_y*2 <= font_pt * 2.2`)                |
| `status_banner` | Hug             | `(mut v, key, symbol, title, subtitle, extra, tone: BannerTone, size: ControlSize, theme)` — rounded tinted status card with icon, title, optional subtitle, and optional 3rd metric/error line |

```blood
fishkit_ui.text_input(mut v, "host_in", "Host", s.host_field, .Fill, .Compact, theme, |move c| Msg.HostChanged { change: move c })
fishkit_ui.status_banner(mut v, "st", "checkmark.circle.fill", "Connected", "nas · 127.0.0.1:1088", "2 active · ↓ 1.2 MB/s", .Accent, .Compact, theme)
```

### Segment Tabs, Typography, Dividers & Badges

- `segment_icon_tab(mut v, key, symbol, label, active, theme, move msg)` — `26 pt` tall `.Fill` icon tab for inspector headers.
- `segment_text_tab(mut v, key, label, active, theme, move msg)` — `26 pt` tall `.Fill` text tab for inspector/toolbar switchers.
- `title_label(mut v, key, text, theme)` — `18 pt` semibold page title.
- `section_label(mut v, key, text, theme)` — `10.5 pt` semibold muted uppercase section heading (regular layouts).
- `compact_section_label(mut v, key, text, theme)` — `10 pt` semibold muted uppercase section heading (inspectors).
- `body_label(mut v, key, text, theme)` — `12 pt` regular muted description text.
- `hairline(mut v, key, theme)` — `1 pt` horizontal decorative divider.
- `vsep(mut v, key, theme)` — `1 pt` vertical decorative divider.
- `monogram_badge(mut v, key, mono, bg, fg, side)` — rounded square badge with `radius = side * 0.28`.
- `site_badge(mut v, key, host, sleeping)` — `18×18 pt` deterministic vivid monogram badge keyed by `site_badge_color(host)`.

---

## 6. App Shell State & Layout Scaffolds (`shell.blood`)

### `GlassShellState`

Holds collapsible/hover-peek sidebar state, animated right shelf width, and
selected glass material:

```blood
let shell = fishkit_ui.GlassShellState.new(true, 220.0, 0u32)
shell.toggle_rail()
shell.toggle_shelf()
let opened = shell.on_hover_move(x_pt, now_ns)
let collapsed = shell.tick_hover_collapse(now_ns, drag_active)
let (changed, still_anim) = shell.step_anim(now_ns)
let wait_ms = shell.poll_wait_ms(scene.wants_frame(), still_anim) // 16ms anim, 25ms hover, 30s idle
```

### Layout Scaffolds

- **`topbar_frame(mut v) { mut v => ... }`**: 44 pt top bar with automatic 68 pt macOS traffic-light spacer on the left.
- **`inspector_frame(mut v, width, |mut v| { header }, |mut v| { body })`**: animated right inspector panel with header row + body.
- **`settings_frame(mut v, theme, |mut v| { nav }, |mut v| { body })`**: 186 pt left section nav + vertical hairline + scrollable right content column.

---

## 7. Complete Minimal App Example (Fast Startup + Zero Idle CPU)

```blood
namespace my_fish_app

enum Msg { ToggleRail, ToggleShelf, ToggleSettings }

struct State {
    shell: fishkit_ui.GlassShellState = fishkit_ui.GlassShellState.new(true, 220.0, 0u32)
    settings_open: bool = false
}

fn update(mut s: State, move msg: Msg) {
    match msg {
        .ToggleRail => s.shell.toggle_rail()
        .ToggleShelf => s.shell.toggle_shelf()
        .ToggleSettings => s.settings_open = !s.settings_open
    }
}

fn draw(s: State, mut v: ui.View<Msg>) {
    let theme = ui.tokens.Theme.Dark
    v.col("root", ui.Box.fill()) { mut v =>
        fishkit_ui.topbar_frame(mut v) { mut v =>
            v.spacer("sp", .Fill, .Hug)
            fishkit_ui.symbol_button(mut v, "prefs", "gearshape", "Settings", .Muted, s.settings_open, theme, .ToggleSettings)
            fishkit_ui.symbol_button(mut v, "shelf", "sidebar.right", "Inspector", .Muted, s.shell.shelf_open, theme, .ToggleShelf)
        }
        v.row("body", ui.Box.fill()) { mut v =>
            v.col("stage", ui.Box.fill().with_pad_all(16.0)) { mut v =>
                if s.settings_open {
                    fishkit_ui.settings_frame(mut v, theme, |mut v| {
                        fishkit_ui.list_row(mut v, "n0", "gearshape", "General", "", true, false, false, theme, .ToggleSettings)
                    }, |mut v| {
                        fishkit_ui.title_label(mut v, "t", "General", theme)
                        fishkit_ui.body_label(mut v, "b", "Your app preferences live here.", theme)
                    })
                } else {
                    fishkit_ui.title_label(mut v, "h", "Hello Liquid Glass", theme)
                }
            }
            if s.shell.shelf_open || s.shell.right_w() > fishkit_ui.CONTENT_INSET {
                fishkit_ui.inspector_frame(mut v, s.shell.right_w(), |mut v| {
                    fishkit_ui.segment_text_tab(mut v, "tab0", "Details", true, theme, .ToggleShelf)
                }, |mut v| {
                    fishkit_ui.compact_section_label(mut v, "s0", "INFO", theme)
                    fishkit_ui.compact_row(mut v, "r0", "sparkles", "Status", "Ready", false, true, false, theme, .ToggleRail)
                })
            }
        }
    }
}

pub fn main() -> u8 {
    provide { ui.WindowHost } {
        let sh = ui.Window.open(960.0, 640.0, "My Fish App", ui.tokens.Theme.Dark, .Standard { tabbed: true })
        if !sh.is_open() { return 1u8 }
        defer sh.close()
        let _ = fishkit_ui.glass_window_apply(mut sh, .Regular, .Dark)

        let s = State {}
        let scene = ui.Scene.new<Msg>(960.0, 640.0)
        let text = ui.OutlineText {}
        let empty_ev = ui.engine.HostEvent { kind: 0u32, mods: 0u32, a: 0, b: 0, t_ns: 0u64 }
        let evs: [ui.engine.HostEvent; 32] = [empty_ev; 32]

        // Present first frame immediately before any deferred disk/network setup.
        let first_kind = scene.step_host_with(s, mut sh, draw)
        let _ = sh.present(mut scene, first_kind, scene.wants_frame())

        let still_anim = false
        loop {
            if scene.quit || !sh.is_open() { break }
            let wait_ms = s.shell.poll_wait_ms(scene.wants_frame(), still_anim)
            let n = sh.poll_window(wait_ms, mut evs, mut scene, text)
            let need_redraw = false
            for i in 0u64..n {
                let ev = evs[i]
                if ev.kind == ui.engine.EV_MOVE && s.shell.on_hover_move(ev.a / 16i32, ui.WindowHost.now_ns()) {
                    need_redraw = true
                }
                let alive = sh.route_event_with(ev, mut scene, mut s, draw) { mut state, move msg, move cmds =>
                    update(mut state, move msg)
                    move cmds
                }
                if !alive { scene.quit = true; break }
            }
            if scene.quit || !sh.is_open() { break }
            let now_ns = ui.WindowHost.now_ns()
            if s.shell.tick_hover_collapse(now_ns, false) { need_redraw = true }
            let (anim_changed, next_anim) = s.shell.step_anim(now_ns)
            still_anim = next_anim
            if anim_changed { need_redraw = true }
            if n > 0u64 || need_redraw || scene.wants_frame() || still_anim {
                if need_redraw { scene.invalidate() }
                let kind = scene.step_host_with(s, mut sh, draw)
                if !(kind is ui.engine.FrameKind.Idle) || need_redraw {
                    let _ = sh.present(mut scene, kind, scene.wants_frame() || still_anim)
                }
            }
        }
        0u8
    }
}
```

---

## 8. Layout, Typography & Input Gotchas

1. **Always use `scene.step_host_with(s, mut sh, draw)` in live macOS windows** so CoreText (`HostText`) measures every label accurately; keep `ui.OutlineText {}` strictly for headless `FakeShell` tests (and as the dummy parameter passed to `Window.poll_window`).
2. **Single-line `text_input` vertical centering**: keep inner height `h - pad.top - pad.bottom` at or below `font_size_pt * 2.2` (`RUN_WRAP_HEIGHT_RATIO`) so Metal vertically centers text instead of switching to top-aligned multiline wrapping. `fishkit_ui.text_input` enforces this automatically for both `.Compact` and `.Regular`.
3. **Separate container and label styles on pill buttons**: never pass container padding to `v.text_box` inside a `v.row` button — `fishkit_ui.pill_button` keeps label `pad: ui.Insets.zero()` so `.Hug` buttons never clip.
4. **Modifier tracking across mouse release**: `shell_mac.m` delivers `EV_UP` with `mods == 0`. Track held modifier keys (`Cmd`, `Option`, `Control`) via `EV_MODS` and clear them on `EV_BLUR`, never on `EV_UP`.
5. **Idle wakeups**: never hardcode `wait_ms = 16` in an idle loop. Use `GlassShellState.poll_wait_ms(...)` and skip `step_host_with` when `n == 0 && !need_redraw && !scene.wants_frame() && !still_anim` — native input and `post_event` wake `poll_window` immediately with 0 ms latency.
