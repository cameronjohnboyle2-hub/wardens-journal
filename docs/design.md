# Illustrated journal and DM desk

[Home](screenshots/home.png) · [Threads](screenshots/threads.png) · [Detail](screenshots/detail.png) · [DM desk](screenshots/dm-preview.png)

These browser captures supersede the early parchment concept in visuals/threads.png. Use live HTML for every control and label. The visual references use synthetic content.

## Player layout

- Use plain warm ivory (#faf3e7), ink (#201b17) and vermilion (#9f3019). Set headings and narrative in Georgia with a serif fallback. Use tracked system sans for short section and session labels. Keep the left edge aligned and artwork large. Omit textured binding and ornamental dividers.
- Home shows the character, an illustrated scene, session and place, then three recent links. Keep Leafland’s bridge and wolves as demo artwork. The other three characters keep their provisional watercolors. Provide an accessible fallback if any painting fails.
- Put thread excerpts on the left and illustrations on the right. Keep compact lists image-first. Show observations beneath the shared account. Sort threads by the latest session the viewer knows about. Never give players objectives or a score.
- Keep Home, Threads, World, Journal and Library in that order. Use a line and color for the selected tab. Keep Back and Search separate from the title. Preserve keyboard focus, list scroll, and the five tabs during navigation.

## DM layout

The dark desk uses system sans for controls, serif headings and apricot actions. Show current audience and read status separately from recipient choices. Review the specific audience before writing. On wide screens place the read-only journal beside the editor. Stack them on narrow screens. Preview must reuse the player renderer without read or share mutations.

Keep controls as text and inline SVG. No fake handwriting for paragraphs. Support 320–430 px widths, 200% text zoom, large targets (44 px minimum), visible keyboard focus, reduced motion and screen-reader announcements. On wide screens center the page at about 600 px. Give the DM a two-pane editor with a phone-width preview.

## Assets and states

The DM’s Warden Figurines folder is the likeness reference for future character art. These images are not bundled. Start with initials and restrained line art where individual assets are missing. Keep meaningful alt text within the same authorization boundary as the image. Never copy story text out of the comparison as verified facts.

Loading uses quiet blank lines. Empty sections say what belongs there without naming hidden items. On connection loss show “Reconnecting” plus Retry. Keep the current authorized view only in memory until expiry, switch or logout. Collapse revoked detail to “This entry is unavailable.” Recheck on focus. No persistent offline cache of campaign content. Test the longest names and a missing portrait before adding decorative textures.

## Release screens

The following captures use development fixtures. The player screens use the local demo adapter. The desktop DM screens use isolated UI test responses. The live Supabase browser suite also captures screens in the [verification artifact](https://github.com/cameronjohnboyle2-hub/wardens-journal/actions/workflows/journal.yml).

| Home | Threads | World |
| --- | --- | --- |
| [Home](screenshots/release/player-home.png) | [Threads](screenshots/release/player-threads.png) | [World](screenshots/release/player-world.png) |

| Journal | Library | Media viewer |
| --- | --- | --- |
| [Journal](screenshots/release/player-journal.png) | [Library](screenshots/release/player-library.png) | [Zoom](screenshots/release/player-media.png) |

| Live desk | Entry editor | Import review |
| --- | --- | --- |
| [Live desk](screenshots/release/dm-live.png) | [Editor](screenshots/release/dm-editor.png) | [Imports](screenshots/release/dm-imports.png) |

Regenerate the local captures with `JOURNAL_RELEASE_SCREENSHOTS=docs/screenshots/release npm run test:e2e` after installing Playwright Chromium. The live suite uploads separate synthetic screenshots from the disposable backend.
