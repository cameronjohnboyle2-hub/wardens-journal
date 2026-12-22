# Visual implementation

![Home, Threads and detail](visuals/threads.png)

Read all three panels left to right. They show one app at three points in a visit. Use the physical field journal treatment throughout. The text specification and filtered fixture govern content. The detail shown is **after** the DM shares the map with Leafland. Keep the image outside public assets. Use original replaceable illustrations and live HTML text.

## Building the page

At 390 CSS pixels wide, reserve about 30 px for a stitched spine, start content near x=50 and leave 20 px on the right. Anchor a narrow fabric ribbon at the top. Center the character’s journal title with a search icon at the far right. Let a watercolor portrait fade into the paper. The landscape and companions should sit behind the portrait, with no text printed over faces. Let art take about a quarter of a tall screen and shrink on short screens. Keep location, session and the first recent entry visible at ordinary phone sizes. On Home pair the druid with two dire wolves, Vak and Thrag. Render recent entries as ruled links. On Threads use an ink vignette beside each title and a short excerpt. Collapse illustrations before clipping text. On detail switch the title bar to Back and Search, follow the heading with an optional landscape, session label, summary, personal observations and related links. Omit absent sections completely. The journal works without artwork.

Keep Home, Threads, World, Journal and Library fixed along the bottom with thin ink icons, live labels and a dark underline plus aria-current on the selected tab. Allow wrapping at large font sizes. Reserve bottom padding for the full bar and device safe area. Restore the previous scroll position and focus on back. Use a small ink notice for new material without shifting the reading position.

| Proposed CSS token | Value | Use |
| --- | --- | --- |
| paper | #F6E8CC | Base, subtle grain at edges only |
| ink | #2C2019 | Main text and icons |
| secondary | #624B35 | Session labels and captions |
| rule | #AF936B | Nonessential borders |
| ribbon | #374B30 / #793C2D / #524234 / #314866 | Leafland / Balasar / Grug / Galador |
| type | Georgia, serif | 17/25 body, 25/30 headings, 13/18 controls |

Use CSS variables and Tailwind utilities. Keep controls as text and inline SVG. No fake handwriting for paragraphs. Support 320–430 px widths, 200% text zoom, large targets (44 px minimum), visible keyboard focus, reduced motion and screen-reader announcements. On wide screens center the page at about 600 px. Give the DM a two-pane editor with a phone-width preview.

## Assets and states

The DM’s Warden Figurines folder is the likeness reference for future character art. These images are not bundled. Start with initials and restrained line art where individual assets are missing. Keep meaningful alt text within the same authorization boundary as the image. Never copy story text out of the comparison as verified facts.

Loading uses quiet blank lines. Empty sections say what belongs there without naming hidden items. On connection loss show “Reconnecting” plus Retry. Keep the current authorized view only in memory until expiry, switch or logout. Collapse revoked detail to “This entry is unavailable.” Recheck on focus. No persistent offline cache of campaign content. Test the longest names and a missing portrait before adding decorative textures.
